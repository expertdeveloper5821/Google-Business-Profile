import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"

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

interface ContentCallbackPayload {
  jobId: string
  status: "COMPLETED" | "FAILED"
  n8nExecutionId?: string
  gbpPost?: string
  facebookPost?: string
  instagramCaption?: string
  hashtags?: string[]
  cta?: string
}

// POST /api/internal/content-callback
// Called by n8n when content generation completes or fails.
// Validates HMAC before any DB mutation; deducts AI credit on success.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: ContentCallbackPayload
  try {
    payload = JSON.parse(rawBody) as ContentCallbackPayload
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const { jobId, status } = payload
  if (!jobId || !["COMPLETED", "FAILED"].includes(status)) {
    return NextResponse.json(
      { error: "Missing jobId or invalid status." },
      { status: 422 }
    )
  }

  const draft = await db.contentDraft.findUnique({
    where: { id: jobId },
    select: { id: true, businessId: true, createdBy: true, status: true },
  })
  if (!draft) {
    return NextResponse.json({ error: "Content draft not found." }, { status: 404 })
  }

  if (draft.status === "COMPLETED" || draft.status === "FAILED") {
    return NextResponse.json({ data: { jobId, alreadyProcessed: true } })
  }

  await db.contentDraft.update({
    where: { id: jobId },
    data: {
      status,
      n8nExecutionId: payload.n8nExecutionId ?? null,
      gbpPost: payload.gbpPost ?? null,
      facebookPost: payload.facebookPost ?? null,
      instagramCaption: payload.instagramCaption ?? null,
      hashtags: payload.hashtags ?? [],
      cta: payload.cta ?? null,
    },
  })

  if (status === "COMPLETED") {
    await db.aiCreditUsage.create({
      data: {
        userId: draft.createdBy,
        businessId: draft.businessId,
        actionType: "CONTENT_GEN",
        creditsUsed: 1,
        n8nExecutionId: payload.n8nExecutionId ?? null,
      },
    })
  }

  await appendAuditLog({
    userId: draft.createdBy,
    businessId: draft.businessId,
    action: "CONTENT_COMPLETE",
    resourceType: "ContentDraft",
    resourceId: jobId,
    metadata: { status, n8nExecutionId: payload.n8nExecutionId ?? null },
  })

  return NextResponse.json({ data: { jobId, status } })
}
