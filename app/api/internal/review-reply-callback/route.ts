import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { decryptToken } from "@/lib/token-encryption"
import { env } from "@/lib/env"
import type { GbpConnection } from "@prisma/client"

const GBP_ACCOUNTS_URL = "https://mybusiness.googleapis.com/v4/accounts"
const REPLY_TIMEOUT_MS = 10_000

function validateHmac(body: string, signature: string | null): boolean {
  const secret = env.N8N_WEBHOOK_SECRET
  if (!signature || !secret) return false
  const expected = createHmac("sha256", secret).update(body).digest("hex")
  const incoming = signature.startsWith("sha256=") ? signature.slice(7) : signature
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(incoming, "hex"))
  } catch {
    return false
  }
}

interface ReviewReplyCallbackPayload {
  jobId: string
  reviewId: string
  status: "COMPLETED" | "FAILED"
  replyText?: string
  n8nExecutionId?: string
}

async function getValidAccessToken(connection: GbpConnection): Promise<string> {
  const bufferMs = 60_000
  if (
    connection.tokenExpiry &&
    connection.tokenExpiry.getTime() > Date.now() + bufferMs
  ) {
    return decryptToken(connection.accessTokenEnc)
  }

  const refreshToken = decryptToken(connection.refreshTokenEnc)
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  })
  if (!res.ok) throw new Error(`Token refresh failed (${res.status})`)

  const { encryptToken } = await import("@/lib/token-encryption")
  const data = (await res.json()) as {
    access_token: string
    expires_in: number
    refresh_token?: string
  }
  await db.gbpConnection.update({
    where: { id: connection.id },
    data: {
      accessTokenEnc: encryptToken(data.access_token),
      tokenExpiry: new Date(Date.now() + data.expires_in * 1000),
      ...(data.refresh_token && { refreshTokenEnc: encryptToken(data.refresh_token) }),
    },
  })
  return data.access_token
}

// POST /api/internal/review-reply-callback
// Called by n8n when AI reply generation finishes. Validates HMAC, updates DB,
// and posts the reply to GBP if auto-reply is enabled for the business.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: ReviewReplyCallbackPayload
  try {
    payload = JSON.parse(rawBody) as ReviewReplyCallbackPayload
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const { jobId, reviewId, status, replyText, n8nExecutionId } = payload
  if (!jobId || !reviewId || !["COMPLETED", "FAILED"].includes(status)) {
    return NextResponse.json(
      { error: "Missing jobId, reviewId, or invalid status." },
      { status: 422 }
    )
  }

  const review = await db.review.findUnique({
    where: { id: reviewId },
    select: {
      id: true,
      businessId: true,
      gbpReviewId: true,
      replyStatus: true,
      business: { select: { ownerId: true, autoReplyEnabled: true } },
    },
  })
  if (!review) {
    return NextResponse.json({ error: "Review not found." }, { status: 404 })
  }

  // If already replied (idempotent)
  if (review.replyStatus === "REPLIED") {
    return NextResponse.json({ data: { reviewId, alreadyProcessed: true } })
  }

  if (status === "FAILED" || !replyText) {
    await db.review.update({
      where: { id: reviewId },
      data: { replyStatus: "AUTO_REPLY_FAILED" },
    })
    await appendAuditLog({
      userId: review.business.ownerId,
      businessId: review.businessId,
      action: "AI_REPLY_FAILED",
      resourceType: "Review",
      resourceId: reviewId,
      metadata: { jobId, n8nExecutionId: n8nExecutionId ?? null },
    })
    return NextResponse.json({ data: { reviewId, status: "AUTO_REPLY_FAILED" } })
  }

  // If auto-reply is enabled, post the reply to GBP now
  if (review.business.autoReplyEnabled) {
    const connection = await db.gbpConnection.findUnique({
      where: { businessId: review.businessId },
    })

    if (connection) {
      try {
        const accessToken = await getValidAccessToken(connection)
        const locationParts = connection.gbpLocationId.split("/")
        const accountId = locationParts[1] ?? ""
        const locationPartId = locationParts[locationParts.length - 1] ?? ""
        const replyUrl = `${GBP_ACCOUNTS_URL}/${accountId}/locations/${locationPartId}/reviews/${review.gbpReviewId}/reply`

        const gbpRes = await fetch(replyUrl, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ comment: replyText }),
          signal: AbortSignal.timeout(REPLY_TIMEOUT_MS),
        })

        if (!gbpRes.ok) {
          // GBP post failed — save generated text but mark failed
          await db.review.update({
            where: { id: reviewId },
            data: { replyText, replyStatus: "AUTO_REPLY_FAILED" },
          })
          await appendAuditLog({
            userId: review.business.ownerId,
            businessId: review.businessId,
            action: "AI_REPLY_FAILED",
            resourceType: "Review",
            resourceId: reviewId,
            metadata: { jobId, reason: `GBP error ${gbpRes.status}` },
          })
          return NextResponse.json({ data: { reviewId, status: "AUTO_REPLY_FAILED" } })
        }
      } catch {
        await db.review.update({
          where: { id: reviewId },
          data: { replyText, replyStatus: "AUTO_REPLY_FAILED" },
        })
        return NextResponse.json({ data: { reviewId, status: "AUTO_REPLY_FAILED" } })
      }
    }
  }

  const now = new Date()
  await db.review.update({
    where: { id: reviewId },
    data: {
      replyText,
      replyDate: now,
      replyStatus: "REPLIED",
    },
  })

  await db.aiCreditUsage.create({
    data: {
      userId: review.business.ownerId,
      businessId: review.businessId,
      actionType: "REVIEW_REPLY",
      creditsUsed: 1,
      n8nExecutionId: n8nExecutionId ?? null,
    },
  })

  await appendAuditLog({
    userId: review.business.ownerId,
    businessId: review.businessId,
    action: "REVIEW_REPLY",
    resourceType: "Review",
    resourceId: reviewId,
    metadata: { jobId, aiGenerated: true, autoPosted: review.business.autoReplyEnabled },
  })

  return NextResponse.json({ data: { reviewId, status: "REPLIED" } })
}
