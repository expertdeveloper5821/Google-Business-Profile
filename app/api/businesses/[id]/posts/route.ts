import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { validateScheduledAt } from "@/lib/scheduler/validate"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string }> }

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

// GET /api/businesses/:id/posts?status=SCHEDULED|DRAFT|PUBLISHED|FAILED
export const GET = requirePermission<Ctx>("content:schedule")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const { searchParams } = new URL(req.url)
  const statusFilter = searchParams.get("status")

  const posts = await db.scheduledPost.findMany({
    where: {
      businessId: id,
      ...(statusFilter ? { status: statusFilter } : {}),
    },
    include: { publications: true },
    orderBy: { scheduledAt: "asc" },
  })

  return NextResponse.json({ data: posts })
})

// POST /api/businesses/:id/posts
export const POST = requirePermission<Ctx>("content:schedule")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  let body: {
    title?: unknown
    bodyText?: unknown
    platforms?: unknown
    scheduledAt?: unknown
    status?: unknown
    metadata?: unknown
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const bodyText =
    typeof body.bodyText === "string" ? body.bodyText.trim() : ""
  if (!bodyText) {
    return NextResponse.json({ error: "bodyText is required." }, { status: 422 })
  }

  if (!Array.isArray(body.platforms) || body.platforms.length === 0) {
    return NextResponse.json(
      { error: "At least one platform is required." },
      { status: 422 }
    )
  }

  const platforms = body.platforms as string[]
  const validPlatforms = ["GBP", "FACEBOOK", "INSTAGRAM"]
  for (const p of platforms) {
    if (!validPlatforms.includes(p)) {
      return NextResponse.json(
        { error: `Invalid platform: ${p}. Must be one of ${validPlatforms.join(", ")}.` },
        { status: 422 }
      )
    }
  }

  const status =
    typeof body.status === "string" && body.status === "DRAFT" ? "DRAFT" : "SCHEDULED"

  // Validate scheduledAt only when not saving as draft
  let scheduledAt: Date
  if (typeof body.scheduledAt === "string") {
    scheduledAt = new Date(body.scheduledAt)
    if (isNaN(scheduledAt.getTime())) {
      return NextResponse.json({ error: "Invalid scheduledAt date." }, { status: 422 })
    }
  } else {
    return NextResponse.json({ error: "scheduledAt is required." }, { status: 422 })
  }

  if (status === "SCHEDULED") {
    const validationError = validateScheduledAt(scheduledAt, new Date())
    if (validationError) {
      return NextResponse.json({ error: validationError.message, code: validationError.code }, { status: 422 })
    }
  }

  const post = await db.scheduledPost.create({
    data: {
      businessId: id,
      createdBy: userId,
      title: typeof body.title === "string" ? body.title.trim() || null : null,
      bodyText,
      platforms,
      scheduledAt,
      status,
      metadata: body.metadata ?? undefined,
    },
  })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "POST_SCHEDULE",
    resourceType: "ScheduledPost",
    resourceId: post.id,
    metadata: { status, platforms },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: post }, { status: 201 })
})
