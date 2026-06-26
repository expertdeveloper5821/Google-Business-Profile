import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

// Resolve resource-level access: ADMIN sees all, AGENCY sees owned/client, OWNER sees own.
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

// GET /api/businesses/:id/health-score
// Returns the most recent health score with breakdown and recommendations.
export const GET = requirePermission<Ctx>("health-score:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const healthScore = await db.healthScore.findFirst({
    where: { businessId: id },
    orderBy: { computedAt: "desc" },
  })

  // Return null data (not 404) so the client treats "no score yet" as an empty state,
  // not an error worth retrying.
  if (!healthScore) {
    return NextResponse.json({ data: null })
  }

  return NextResponse.json({ data: healthScore })
})
