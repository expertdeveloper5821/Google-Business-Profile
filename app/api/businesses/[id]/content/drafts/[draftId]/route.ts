import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; draftId: string }> }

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

// PATCH /api/businesses/:id/content/drafts/:draftId
// Allows editing generated content fields before publishing.
export const PATCH = requirePermission<Ctx>("content:generate")(async (req, { params }) => {
  const session = await auth()
  const { id, draftId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const draft = await db.contentDraft.findUnique({
    where: { id: draftId },
    select: { id: true, businessId: true, status: true },
  })
  if (!draft || draft.businessId !== id) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 })
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const allowedFields = ["gbpPost", "facebookPost", "instagramCaption", "hashtags", "cta", "prompt"]
  const updateData: Record<string, unknown> = {}
  for (const field of allowedFields) {
    if (Object.hasOwn(body, field)) {
      updateData[field] = body[field]
    }
  }

  const updated = await db.contentDraft.update({
    where: { id: draftId },
    data: updateData,
    select: {
      id: true,
      prompt: true,
      status: true,
      gbpPost: true,
      facebookPost: true,
      instagramCaption: true,
      hashtags: true,
      cta: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ data: updated })
})

// DELETE /api/businesses/:id/content/drafts/:draftId
export const DELETE = requirePermission<Ctx>("content:delete")(async (_req, { params }) => {
  const session = await auth()
  const { id, draftId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const draft = await db.contentDraft.findUnique({
    where: { id: draftId },
    select: { id: true, businessId: true },
  })
  if (!draft || draft.businessId !== id) {
    return NextResponse.json({ error: "Draft not found." }, { status: 404 })
  }

  await db.contentDraft.delete({ where: { id: draftId } })

  return NextResponse.json({ data: { deleted: true } })
})
