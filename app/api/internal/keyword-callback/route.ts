import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"
import type { Prisma } from "@prisma/client"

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

interface KeywordItem {
  keyword: string
  intent: "informational" | "navigational" | "transactional" | "local"
  difficulty: number
  volume: number
  type: "local" | "long-tail" | "gbp-specific" | "competitor" | "general"
}

interface KeywordCallbackPayload {
  jobId: string
  status: "COMPLETED" | "FAILED"
  n8nExecutionId?: string
  keywords?: KeywordItem[]
  externalDataUnavailable?: boolean
}

// POST /api/internal/keyword-callback
// Called by n8n when keyword research completes. Validates HMAC before any DB write.
// Enforces: keywords array must have min 20 and max 100 items on COMPLETED status.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: KeywordCallbackPayload
  try {
    payload = JSON.parse(rawBody) as KeywordCallbackPayload
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const { jobId, status } = payload
  if (!jobId || !["COMPLETED", "FAILED"].includes(status)) {
    return NextResponse.json({ error: "Missing jobId or invalid status." }, { status: 422 })
  }

  const research = await db.keywordResearch.findUnique({
    where: { id: jobId },
    select: { id: true, businessId: true, triggeredBy: true, status: true },
  })
  if (!research) {
    return NextResponse.json({ error: "Research job not found." }, { status: 404 })
  }

  // Idempotent: already processed
  if (research.status === "COMPLETED" || research.status === "FAILED") {
    return NextResponse.json({ data: { jobId, alreadyProcessed: true } })
  }

  if (status === "COMPLETED") {
    const keywords = payload.keywords ?? []
    if (keywords.length < 20) {
      return NextResponse.json(
        { error: `Keyword results must contain at least 20 items; received ${keywords.length}.` },
        { status: 422 }
      )
    }
    // Cap at 100 as specified
    const capped = keywords.slice(0, 100)

    await db.keywordResearch.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        keywords: capped as unknown as Prisma.InputJsonValue,
        n8nExecutionId: payload.n8nExecutionId ?? null,
      },
    })

    await db.aiCreditUsage.create({
      data: {
        userId: research.triggeredBy,
        businessId: research.businessId,
        actionType: "KEYWORD_RESEARCH",
        creditsUsed: 1,
        n8nExecutionId: payload.n8nExecutionId ?? null,
      },
    })
  } else {
    await db.keywordResearch.update({
      where: { id: jobId },
      data: {
        status: "FAILED",
        n8nExecutionId: payload.n8nExecutionId ?? null,
      },
    })
  }

  await appendAuditLog({
    userId: research.triggeredBy,
    businessId: research.businessId,
    action: "KEYWORD_RESEARCH_COMPLETE",
    resourceType: "KeywordResearch",
    resourceId: jobId,
    metadata: { status, n8nExecutionId: payload.n8nExecutionId ?? null },
  })

  return NextResponse.json({ data: { jobId, status } })
}
