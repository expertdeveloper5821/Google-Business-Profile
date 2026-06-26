import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; auditId: string }> }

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

// GET /api/businesses/:id/audits/:auditId — return full audit report
export const GET = requirePermission<Ctx>("audit:read")(async (_req, { params }) => {
  const session = await auth()
  const { id, auditId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const audit = await db.auditReport.findUnique({
    where: { id: auditId, businessId: id },
  })
  if (!audit) {
    return NextResponse.json({ error: "Audit report not found." }, { status: 404 })
  }

  return NextResponse.json({ data: audit })
})
