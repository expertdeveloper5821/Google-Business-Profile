import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import type { BusinessProfile, Prisma } from "@prisma/client"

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

// GET /api/businesses/:id/reviews
// Paginated list with filters: starRating, replyStatus, dateFrom, dateTo
export const GET = requirePermission<Ctx>("review:read")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const url = new URL(req.url)
  const starRatingParam = url.searchParams.get("starRating")
  const replyStatus = url.searchParams.get("replyStatus")
  const dateFrom = url.searchParams.get("dateFrom")
  const dateTo = url.searchParams.get("dateTo")
  const pageParam = url.searchParams.get("page")
  const pageSizeParam = url.searchParams.get("pageSize")

  const page = Math.max(1, parseInt(pageParam ?? "1", 10) || 1)
  const pageSize = Math.min(50, Math.max(1, parseInt(pageSizeParam ?? "20", 10) || 20))
  const skip = (page - 1) * pageSize

  const where: Prisma.ReviewWhereInput = { businessId: id }

  if (starRatingParam) {
    const star = parseInt(starRatingParam, 10)
    if (star >= 1 && star <= 5) where.starRating = star
  }

  if (replyStatus && ["UNREPLIED", "REPLIED", "AUTO_REPLY_FAILED"].includes(replyStatus)) {
    where.replyStatus = replyStatus
  }

  if (dateFrom || dateTo) {
    where.reviewDate = {}
    if (dateFrom) where.reviewDate.gte = new Date(dateFrom)
    if (dateTo) where.reviewDate.lte = new Date(dateTo)
  }

  const [reviews, total] = await Promise.all([
    db.review.findMany({
      where,
      orderBy: { reviewDate: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        gbpReviewId: true,
        reviewerName: true,
        starRating: true,
        reviewText: true,
        reviewDate: true,
        replyText: true,
        replyDate: true,
        replyStatus: true,
        autoReplyEnabled: true,
        createdAt: true,
      },
    }),
    db.review.count({ where }),
  ])

  return NextResponse.json({
    data: reviews,
    meta: { total, page, pageSize, totalPages: Math.ceil(total / pageSize) },
  })
})
