import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; keywordId: string }> }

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

// DELETE /api/businesses/:id/keywords/:keywordId — remove a saved keyword
export const DELETE = requirePermission<Ctx>("keyword:manage")(async (req, { params }) => {
  const session = await auth()
  const { id, keywordId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const keyword = await db.businessKeyword.findUnique({
    where: { id: keywordId, businessId: id },
    select: { id: true, keyword: true },
  })
  if (!keyword) {
    return NextResponse.json({ error: "Keyword not found." }, { status: 404 })
  }

  await db.businessKeyword.delete({ where: { id: keywordId } })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "KEYWORD_DELETE",
    resourceType: "BusinessKeyword",
    resourceId: keywordId,
    metadata: { keyword: keyword.keyword },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return new NextResponse(null, { status: 204 })
})
