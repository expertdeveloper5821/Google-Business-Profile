import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { isReadyToSchedule } from "@/lib/agent/validate"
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

interface SkippedStep {
  step: string
  error: string
}

interface ContentPieceInput {
  title: string
  bodyText: string
  keywords: string[]
}

interface AgentCallbackPayload {
  // If runId is provided and exists, UPDATE that run. Otherwise INSERT using businessId + weekStart.
  runId?: string
  businessId?: string
  weekStart?: string  // "YYYY-MM-DD" — used when INSERT-ing a new run
  status: "COMPLETED" | "PARTIAL" | "FAILED"
  n8nExecutionId?: string
  auditReportId?: string
  keywordsFound?: number
  contentPieces?: ContentPieceInput[]
  skippedSteps?: SkippedStep[]
  summary?: string
}

// POST /api/internal/agent-callback
// Called by n8n when the weekly AI agent workflow completes.
// Validates HMAC, then INSERT or UPDATE agent_runs, logs AGENT_ACTION, and records
// an in-app notification entry for the weekly summary banner.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: AgentCallbackPayload
  try {
    payload = JSON.parse(rawBody) as AgentCallbackPayload
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const { status } = payload
  if (!["COMPLETED", "PARTIAL", "FAILED"].includes(status)) {
    return NextResponse.json({ error: "Invalid status value." }, { status: 422 })
  }

  // Validate content pieces before marking ready-to-schedule
  const rawPieces = payload.contentPieces ?? []
  const validPieces = rawPieces.filter((p) => isReadyToSchedule(p))
  const contentPieceCount = validPieces.length

  let businessId: string
  let runId: string
  let weekStart: Date

  // Determine whether to UPDATE an existing run or INSERT a new one
  if (payload.runId) {
    const existing = await db.agentRun.findUnique({
      where: { id: payload.runId },
      select: { id: true, businessId: true, status: true, weekStart: true },
    })
    if (!existing) {
      return NextResponse.json({ error: "Agent run not found." }, { status: 404 })
    }

    // Idempotent: already finalized
    if (["COMPLETED", "PARTIAL", "FAILED"].includes(existing.status)) {
      return NextResponse.json({ data: { runId: existing.id, alreadyProcessed: true } })
    }

    businessId = existing.businessId
    runId = existing.id
    weekStart = existing.weekStart
  } else {
    // INSERT path: businessId + weekStart are required
    if (!payload.businessId || !payload.weekStart) {
      return NextResponse.json(
        { error: "Either runId or both businessId and weekStart are required." },
        { status: 422 }
      )
    }

    const business = await db.businessProfile.findUnique({
      where: { id: payload.businessId, isActive: true },
      select: { id: true },
    })
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 })
    }

    weekStart = new Date(payload.weekStart)
    if (isNaN(weekStart.getTime())) {
      return NextResponse.json({ error: "Invalid weekStart date." }, { status: 422 })
    }

    businessId = payload.businessId

    // Create a new run record
    const newRun = await db.agentRun.create({
      data: {
        businessId,
        weekStart,
        status: "RUNNING",
        n8nExecutionId: payload.n8nExecutionId ?? null,
        startedAt: new Date(),
      },
    })
    runId = newRun.id
  }

  // Validate auditReportId belongs to this business if provided
  if (payload.auditReportId) {
    const report = await db.auditReport.findUnique({
      where: { id: payload.auditReportId, businessId },
      select: { id: true },
    })
    if (!report) {
      return NextResponse.json({ error: "Audit report not found for this business." }, { status: 404 })
    }
  }

  // Compute health_score_delta: diff between the most recent score and the score at weekStart
  let healthScoreDelta: number | null = null
  const [scoreAtWeekStart, latestScore] = await Promise.all([
    db.healthScore.findFirst({
      where: { businessId, computedAt: { lte: weekStart } },
      orderBy: { computedAt: "desc" },
      select: { score: true },
    }),
    db.healthScore.findFirst({
      where: { businessId },
      orderBy: { computedAt: "desc" },
      select: { score: true },
    }),
  ])
  if (scoreAtWeekStart && latestScore) {
    healthScoreDelta = latestScore.score - scoreAtWeekStart.score
  }

  await db.agentRun.update({
    where: { id: runId },
    data: {
      status,
      completedAt: new Date(),
      n8nExecutionId: payload.n8nExecutionId ?? undefined,
      auditReportId: payload.auditReportId ?? undefined,
      keywordsFound: payload.keywordsFound ?? undefined,
      contentPieces: contentPieceCount > 0 ? contentPieceCount : (payload.contentPieces?.length ?? undefined),
      healthScoreDelta,
      skippedSteps: payload.skippedSteps
        ? (payload.skippedSteps as unknown as Prisma.InputJsonValue)
        : undefined,
      summary: payload.summary ?? undefined,
    },
  })

  // Record AGENT_ACTION in audit_log for every agent run completion
  await appendAuditLog({
    businessId,
    action: "AGENT_ACTION",
    resourceType: "AgentRun",
    resourceId: runId,
    metadata: {
      status,
      n8nExecutionId: payload.n8nExecutionId ?? null,
      keywordsFound: payload.keywordsFound ?? null,
      contentPiecesGenerated: contentPieceCount,
      healthScoreDelta,
      skippedStepCount: payload.skippedSteps?.length ?? 0,
    },
  })

  // In-app notification record for completed/partial runs (within 120s of this handler)
  if (status === "COMPLETED" || status === "PARTIAL") {
    await appendAuditLog({
      businessId,
      action: "AGENT_ACTION",
      resourceType: "AgentRun",
      resourceId: runId,
      metadata: {
        notificationType: "weekly_summary",
        status,
        weekStart: weekStart.toISOString().slice(0, 10),
        healthScoreDelta,
        keywordsFound: payload.keywordsFound ?? null,
        contentPiecesGenerated: contentPieceCount,
        summary: payload.summary ?? null,
      },
    })
  }

  return NextResponse.json({ data: { runId, status, healthScoreDelta } })
}
