import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; researchId: string }> }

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

// GET /api/businesses/:id/keywords/research/:researchId
// Poll keyword research status or retrieve results.
export const GET = requirePermission<Ctx>("keyword:research")(async (_req, { params }) => {
  const session = await auth()
  const { id, researchId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const research = await db.keywordResearch.findUnique({
    where: { id: researchId, businessId: id },
    select: {
      id: true,
      status: true,
      keywords: true,
      n8nExecutionId: true,
      createdAt: true,
    },
  })

  if (!research) {
    return NextResponse.json({ error: "Research job not found." }, { status: 404 })
  }

  return NextResponse.json({ data: research })
})
