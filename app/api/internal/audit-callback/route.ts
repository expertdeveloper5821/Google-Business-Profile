import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"
import type { Prisma } from "@prisma/client"

// Validates the HMAC-SHA256 signature sent by n8n in X-N8N-Signature.
// The signature may be bare hex or prefixed with "sha256=".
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

interface AuditCallbackPayload {
  jobId: string
  status: "COMPLETED" | "FAILED"
  n8nExecutionId?: string
  summary?: string
  profileQualityScore?: number | null
  seoStrengthScore?: number | null
  reputationScore?: number | null
  activityLevelScore?: number | null
  competitorPositionScore?: number | null
  findings?: Prisma.InputJsonValue
  actionItems?: Prisma.InputJsonValue
  competitorData?: Prisma.InputJsonValue
}

// POST /api/internal/audit-callback
// Called by n8n when audit processing completes or fails.
// Validates HMAC before any DB mutation; deducts AI credit on success.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: AuditCallbackPayload
  try {
    payload = JSON.parse(rawBody) as AuditCallbackPayload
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

  const audit = await db.auditReport.findUnique({
    where: { id: jobId },
    select: { id: true, businessId: true, triggeredBy: true, status: true },
  })
  if (!audit) {
    return NextResponse.json({ error: "Audit not found." }, { status: 404 })
  }

  // Idempotent: already processed
  if (audit.status === "COMPLETED" || audit.status === "FAILED") {
    return NextResponse.json({ data: { jobId, alreadyProcessed: true } })
  }

  await db.auditReport.update({
    where: { id: jobId },
    data: {
      status,
      completedAt: new Date(),
      n8nExecutionId: payload.n8nExecutionId ?? null,
      summary: payload.summary ?? null,
      profileQualityScore: payload.profileQualityScore ?? null,
      seoStrengthScore: payload.seoStrengthScore ?? null,
      reputationScore: payload.reputationScore ?? null,
      activityLevelScore: payload.activityLevelScore ?? null,
      competitorPositionScore: payload.competitorPositionScore ?? null,
      findings: payload.findings ?? undefined,
      actionItems: payload.actionItems ?? undefined,
      competitorData: payload.competitorData ?? undefined,
    },
  })

  // Deduct 1 AI credit on successful completion
  if (status === "COMPLETED") {
    await db.aiCreditUsage.create({
      data: {
        userId: audit.triggeredBy,
        businessId: audit.businessId,
        actionType: "AUDIT",
        creditsUsed: 1,
        n8nExecutionId: payload.n8nExecutionId ?? null,
      },
    })
  }

  await appendAuditLog({
    userId: audit.triggeredBy,
    businessId: audit.businessId,
    action: "AUDIT_COMPLETE",
    resourceType: "AuditReport",
    resourceId: jobId,
    metadata: { status, n8nExecutionId: payload.n8nExecutionId ?? null },
  })

  return NextResponse.json({ data: { jobId, status } })
}
