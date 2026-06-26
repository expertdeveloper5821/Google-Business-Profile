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

// GET /api/businesses/:id/health-score/history
// Returns up to 90 days of daily health score rows ordered newest-first.
export const GET = requirePermission<Ctx>("health-score:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)

  const history = await db.healthScore.findMany({
    where: {
      businessId: id,
      computedAt: { gte: ninetyDaysAgo },
    },
    orderBy: { computedAt: "desc" },
    select: {
      id: true,
      score: true,
      profileCompletenessScore: true,
      reviewScore: true,
      photoScore: true,
      postFrequencyScore: true,
      keywordPresenceScore: true,
      localSeoScore: true,
      computedAt: true,
    },
  })

  return NextResponse.json({ data: history, meta: { count: history.length } })
})
