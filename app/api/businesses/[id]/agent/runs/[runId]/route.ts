import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string; runId: string }> }

async function getAuthorizedBusiness(businessId: string, userId: string, role: string) {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
    select: { id: true, ownerId: true, agencyId: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
}

// GET /api/businesses/:id/agent/runs/:runId — full run summary with skipped steps
export const GET = requirePermission<Ctx>("agent:read")(async (_req, { params }) => {
  const session = await auth()
  const { id, runId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const run = await db.agentRun.findUnique({
    where: { id: runId, businessId: id },
    include: {
      auditReport: {
        select: { id: true, status: true, summary: true, createdAt: true },
      },
    },
  })
  if (!run) {
    return NextResponse.json({ error: "Agent run not found." }, { status: 404 })
  }

  return NextResponse.json({
    data: {
      id: run.id,
      status: run.status,
      weekStart: run.weekStart.toISOString().slice(0, 10),
      keywordsFound: run.keywordsFound,
      contentPieces: run.contentPieces,
      healthScoreDelta: run.healthScoreDelta,
      skippedSteps: run.skippedSteps,
      summary: run.summary,
      n8nExecutionId: run.n8nExecutionId,
      auditReport: run.auditReport
        ? {
            ...run.auditReport,
            createdAt: run.auditReport.createdAt.toISOString(),
          }
        : null,
      startedAt: run.startedAt?.toISOString() ?? null,
      completedAt: run.completedAt?.toISOString() ?? null,
      createdAt: run.createdAt.toISOString(),
    },
  })
})
