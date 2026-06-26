import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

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

// GET /api/businesses/:id/agent/runs — list all agent runs ordered by week_start DESC
export const GET = requirePermission<Ctx>("agent:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const runs = await db.agentRun.findMany({
    where: { businessId: id },
    orderBy: { weekStart: "desc" },
    select: {
      id: true,
      status: true,
      weekStart: true,
      keywordsFound: true,
      contentPieces: true,
      healthScoreDelta: true,
      summary: true,
      startedAt: true,
      completedAt: true,
      createdAt: true,
    },
  })

  return NextResponse.json({
    data: runs.map((r) => ({
      ...r,
      weekStart: r.weekStart.toISOString().slice(0, 10),
      startedAt: r.startedAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  })
})
