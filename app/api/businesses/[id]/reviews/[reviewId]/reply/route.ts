import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { decryptToken } from "@/lib/token-encryption"
import type { BusinessProfile, GbpConnection } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; reviewId: string }> }

const GBP_ACCOUNTS_URL = "https://mybusiness.googleapis.com/v4/accounts"
const REPLY_CHAR_LIMIT = 4096
const GBP_REPLY_TIMEOUT_MS = 10_000

async function getAuthorizedBusiness(
  businessId: string,
  userId: string,
  role: string
): Promise<BusinessProfile | null> {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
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

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`GBP token refresh failed (${res.status}): ${body}`)
  }

  const { encryptToken } = await import("@/lib/token-encryption")
  const data = (await res.json()) as {
    access_token: string
    expires_in: number
    refresh_token?: string
  }
  const newExpiry = new Date(Date.now() + data.expires_in * 1000)

  await db.gbpConnection.update({
    where: { id: connection.id },
    data: {
      accessTokenEnc: encryptToken(data.access_token),
      tokenExpiry: newExpiry,
      ...(data.refresh_token && {
        refreshTokenEnc: encryptToken(data.refresh_token),
      }),
    },
  })

  return data.access_token
}

// POST /api/businesses/:id/reviews/:reviewId/reply
// Manual reply: validates ≤4096 chars, POSTs to GBP API, updates DB, logs audit event.
export const POST = requirePermission<Ctx>("review:reply")(async (req, { params }) => {
  const session = await auth()
  const { id, reviewId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  let body: { replyText?: string }
  try {
    body = (await req.json()) as { replyText?: string }
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const replyText = body.replyText?.trim() ?? ""
  if (!replyText) {
    return NextResponse.json({ error: "replyText is required." }, { status: 422 })
  }
  if (replyText.length > REPLY_CHAR_LIMIT) {
    return NextResponse.json(
      {
        error: `Reply exceeds character limit.`,
        count: replyText.length,
        max: REPLY_CHAR_LIMIT,
      },
      { status: 422 }
    )
  }

  const review = await db.review.findUnique({
    where: { id: reviewId },
    select: { id: true, gbpReviewId: true, businessId: true },
  })
  if (!review || review.businessId !== id) {
    return NextResponse.json({ error: "Review not found." }, { status: 404 })
  }

  // Build GBP reply URL from the stored location ID
  const connection = await db.gbpConnection.findUnique({ where: { businessId: id } })
  if (!connection) {
    return NextResponse.json(
      { error: "GBP not connected for this business." },
      { status: 422 }
    )
  }

  let accessToken: string
  try {
    accessToken = await getValidAccessToken(connection)
  } catch (err) {
    return NextResponse.json(
      { error: `GBP token error: ${String(err)}` },
      { status: 502 }
    )
  }

  // gbpLocationId format: "accounts/{accountId}/locations/{locationId}"
  const locationParts = connection.gbpLocationId.split("/")
  const accountId = locationParts[1] ?? ""
  const locationPartId = locationParts[locationParts.length - 1] ?? ""
  const replyUrl = `${GBP_ACCOUNTS_URL}/${accountId}/locations/${locationPartId}/reviews/${review.gbpReviewId}/reply`

  let gbpRes: Response
  try {
    gbpRes = await fetch(replyUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ comment: replyText }),
      signal: AbortSignal.timeout(GBP_REPLY_TIMEOUT_MS),
    })
  } catch (err) {
    return NextResponse.json(
      { error: `GBP API request failed: ${String(err)}`, draft: replyText },
      { status: 502 }
    )
  }

  if (!gbpRes.ok) {
    const gbpBody = await gbpRes.text()
    return NextResponse.json(
      {
        error: `GBP rejected the reply (${gbpRes.status}): ${gbpBody}`,
        draft: replyText,
      },
      { status: 502 }
    )
  }

  const now = new Date()
  await db.review.update({
    where: { id: reviewId },
    data: { replyText, replyDate: now, replyStatus: "REPLIED" },
  })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "REVIEW_REPLY",
    resourceType: "Review",
    resourceId: reviewId,
    metadata: { replyLength: replyText.length, manual: true },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({
    data: { reviewId, replyText, replyDate: now.toISOString(), replyStatus: "REPLIED" },
  })
})
