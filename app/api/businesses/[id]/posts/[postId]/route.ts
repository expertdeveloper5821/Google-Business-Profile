import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { validateScheduledAt } from "@/lib/scheduler/validate"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; postId: string }> }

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

// PATCH /api/businesses/:id/posts/:postId
export const PATCH = requirePermission<Ctx>("content:schedule")(async (req, { params }) => {
  const session = await auth()
  const { id, postId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const post = await db.scheduledPost.findUnique({ where: { id: postId, businessId: id } })
  if (!post) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 })
  }

  // Reject edit if already past scheduledAt
  if (post.scheduledAt <= new Date()) {
    return NextResponse.json(
      { error: "Cannot edit a post whose scheduled time has passed." },
      { status: 422 }
    )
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

  const updates: Record<string, unknown> = {}

  if (typeof body.title === "string") updates.title = body.title.trim() || null
  if (typeof body.bodyText === "string") {
    const bt = body.bodyText.trim()
    if (!bt) return NextResponse.json({ error: "bodyText cannot be empty." }, { status: 422 })
    updates.bodyText = bt
  }

  if (Array.isArray(body.platforms)) {
    if (body.platforms.length === 0) {
      return NextResponse.json({ error: "At least one platform is required." }, { status: 422 })
    }
    const validPlatforms = ["GBP", "FACEBOOK", "INSTAGRAM"]
    for (const p of body.platforms) {
      if (!validPlatforms.includes(p as string)) {
        return NextResponse.json({ error: `Invalid platform: ${p}.` }, { status: 422 })
      }
    }
    updates.platforms = body.platforms
  }

  if (typeof body.scheduledAt === "string") {
    const newScheduledAt = new Date(body.scheduledAt)
    if (isNaN(newScheduledAt.getTime())) {
      return NextResponse.json({ error: "Invalid scheduledAt date." }, { status: 422 })
    }
    const targetStatus = (body.status as string) ?? post.status
    if (targetStatus === "SCHEDULED") {
      const validationError = validateScheduledAt(newScheduledAt, new Date())
      if (validationError) {
        return NextResponse.json({ error: validationError.message, code: validationError.code }, { status: 422 })
      }
    }
    updates.scheduledAt = newScheduledAt
  }

  if (typeof body.status === "string") {
    const allowed = ["DRAFT", "SCHEDULED"]
    if (!allowed.includes(body.status)) {
      return NextResponse.json(
        { error: `Status must be one of ${allowed.join(", ")}.` },
        { status: 422 }
      )
    }
    updates.status = body.status
  }

  if (body.metadata !== undefined) updates.metadata = body.metadata

  const updated = await db.scheduledPost.update({
    where: { id: postId },
    data: updates,
  })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "POST_UPDATE",
    resourceType: "ScheduledPost",
    resourceId: postId,
    metadata: { updatedFields: Object.keys(updates) },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: updated })
})

// DELETE /api/businesses/:id/posts/:postId
export const DELETE = requirePermission<Ctx>("content:delete")(async (req, { params }) => {
  const session = await auth()
  const { id, postId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const post = await db.scheduledPost.findUnique({ where: { id: postId, businessId: id } })
  if (!post) {
    return NextResponse.json({ error: "Post not found." }, { status: 404 })
  }

  // Reject delete if already past scheduledAt
  if (post.scheduledAt <= new Date()) {
    return NextResponse.json(
      { error: "Cannot delete a post whose scheduled time has passed." },
      { status: 422 }
    )
  }

  await db.scheduledPost.delete({ where: { id: postId } })

  await appendAuditLog({
    userId,
    businessId: id,
    action: "POST_DELETE",
    resourceType: "ScheduledPost",
    resourceId: postId,
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: { deleted: true } })
})
