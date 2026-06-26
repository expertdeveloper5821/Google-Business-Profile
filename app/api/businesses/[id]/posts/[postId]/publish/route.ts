import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { publishPost } from "@/lib/scheduler/publish"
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

// POST /api/businesses/:id/posts/:postId/publish
export const POST = requirePermission<Ctx>("content:schedule")(async (req, { params }) => {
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

  if (post.status === "PUBLISHED") {
    return NextResponse.json({ error: "Post is already published." }, { status: 422 })
  }
  if (post.status === "PUBLISHING") {
    return NextResponse.json({ error: "Post is already being published." }, { status: 422 })
  }

  await db.scheduledPost.update({
    where: { id: postId },
    data: { status: "PUBLISHING" },
  })

  // Fire-and-forget; result recorded in post_publications
  publishPost({ ...post, status: "PUBLISHING" }).catch(() => {
    // publish errors are recorded inside publishPost
  })

  return NextResponse.json({ data: { postId, status: "PUBLISHING" } }, { status: 202 })
})
