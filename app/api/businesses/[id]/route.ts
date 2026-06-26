import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string }> }

// Resolve resource-level access: ADMIN sees all, AGENCY sees owned+client, OWNER sees own.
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

// GET /api/businesses/:id
export const GET = requirePermission<Ctx>("business:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  return NextResponse.json({ data: business })
})

// PATCH /api/businesses/:id
export const PATCH = requirePermission<Ctx>("business:update")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const body = await req.json().catch(() => ({})) as Record<string, string | undefined>
  const { name, address, phone, websiteUrl, category, description } = body

  const updated = await db.businessProfile.update({
    where: { id },
    data: {
      ...(name !== undefined && { name: name.trim() || null }),
      ...(address !== undefined && { address: address.trim() || null }),
      ...(phone !== undefined && { phone: phone.trim() || null }),
      ...(websiteUrl !== undefined && { websiteUrl: websiteUrl.trim() || null }),
      ...(category !== undefined && { category: category.trim() || null }),
      ...(description !== undefined && { description: description.trim() || null }),
    },
  })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "BUSINESS_UPDATE",
    resourceType: "BusinessProfile",
    resourceId: id,
    metadata: { updatedFields: Object.keys(body) },
  })

  return NextResponse.json({ data: updated })
})

// DELETE /api/businesses/:id — soft-delete by setting isActive = false
export const DELETE = requirePermission<Ctx>("business:delete")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  await db.businessProfile.update({
    where: { id },
    data: { isActive: false },
  })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "BUSINESS_DELETE",
    resourceType: "BusinessProfile",
    resourceId: id,
  })

  return NextResponse.json({ data: { id, deleted: true } })
})
