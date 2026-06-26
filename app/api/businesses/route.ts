import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { FREE_BUSINESS_LIMIT, AGENCY_BUSINESS_LIMIT, PLANS } from "@/lib/constants"

// GET /api/businesses — list businesses visible to the current user
export const GET = requirePermission("business:read")(async () => {
  const session = await auth()
  const userId = session!.user.id
  const role = session!.user.role

  const where =
    role === "ADMIN"
      ? { isActive: true }
      : role === "AGENCY"
        ? { isActive: true, OR: [{ ownerId: userId }, { agencyId: userId }] }
        : { ownerId: userId, isActive: true }

  const businesses = await db.businessProfile.findMany({
    where,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      address: true,
      phone: true,
      websiteUrl: true,
      category: true,
      description: true,
      isActive: true,
      agentEnabled: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ data: businesses, meta: { count: businesses.length } })
})

// POST /api/businesses — create a new business profile
export const POST = requirePermission("business:create")(async (req) => {
  const session = await auth()
  const userId = session!.user.id
  const plan = session!.user.subscriptionPlan

  // Enforce Free plan: 1 business max
  if (plan === PLANS.FREE) {
    const count = await db.businessProfile.count({
      where: { ownerId: userId, isActive: true },
    })
    if (count >= FREE_BUSINESS_LIMIT) {
      return NextResponse.json(
        {
          error: "Business limit reached for Free plan. Upgrade to Pro to add more.",
          code: "PLAN_LIMIT_EXCEEDED",
          upgradeTarget: "PRO",
        },
        { status: 403 }
      )
    }
  }

  // Enforce Agency plan: 50 businesses max
  if (plan === PLANS.AGENCY) {
    const count = await db.businessProfile.count({
      where: {
        OR: [{ ownerId: userId }, { agencyId: userId }],
        isActive: true,
      },
    })
    if (count >= AGENCY_BUSINESS_LIMIT) {
      return NextResponse.json(
        {
          error: "Agency business limit reached (50 max).",
          code: "PLAN_LIMIT_EXCEEDED",
        },
        { status: 403 }
      )
    }
  }

  const body = await req.json().catch(() => ({})) as Record<string, string | undefined>
  const { name, address, phone, websiteUrl, category, description } = body

  if (!name?.trim()) {
    return NextResponse.json(
      { error: "Business name is required.", code: "VALIDATION_ERROR" },
      { status: 422 }
    )
  }

  const business = await db.businessProfile.create({
    data: {
      ownerId: userId,
      name: name.trim(),
      address: address?.trim() || null,
      phone: phone?.trim() || null,
      websiteUrl: websiteUrl?.trim() || null,
      category: category?.trim() || null,
      description: description?.trim() || null,
    },
  })

  await appendAuditLog({
    userId,
    businessId: business.id,
    action: "BUSINESS_CREATE",
    resourceType: "BusinessProfile",
    resourceId: business.id,
    metadata: { name: business.name },
  })

  return NextResponse.json({ data: business }, { status: 201 })
})
