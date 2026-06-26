import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

const MIN_DAYS = 7
const MAX_DAYS = 365

function parseDate(value: string | null): Date | null {
  if (!value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

export const GET = requirePermission("analytics:agency")(async (req) => {
  const session = await auth()
  const userId = session!.user.id
  const role = session!.user.role

  const url = new URL(req.url)
  const fromParam = url.searchParams.get("from")
  const toParam = url.searchParams.get("to")

  const now = new Date()
  const toDate = parseDate(toParam) ?? now
  const fromDate = parseDate(fromParam) ?? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < MIN_DAYS || diffDays > MAX_DAYS) {
    return NextResponse.json(
      { error: `Date range must be between ${MIN_DAYS} and ${MAX_DAYS} days.` },
      { status: 400 }
    )
  }

  const businesses = await db.businessProfile.findMany({
    where:
      role === "ADMIN"
        ? { isActive: true }
        : { isActive: true, OR: [{ ownerId: userId }, { agencyId: userId }] },
    select: { id: true, name: true },
  })

  const businessIds = businesses.map((b) => b.id)

  if (businessIds.length === 0) {
    return NextResponse.json({
      data: {
        period: { from: fromDate.toISOString(), to: toDate.toISOString(), days: diffDays },
        businesses: [],
        aggregate: null,
      },
    })
  }

  const [healthScores, reviews, publications] = await Promise.all([
    db.healthScore.findMany({
      where: {
        businessId: { in: businessIds },
        computedAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { computedAt: "desc" },
      select: { businessId: true, score: true, computedAt: true },
    }),
    db.review.findMany({
      where: {
        businessId: { in: businessIds },
        reviewDate: { gte: fromDate, lte: toDate },
      },
      select: { businessId: true, starRating: true },
    }),
    db.postPublication.findMany({
      where: {
        publishedAt: { gte: fromDate, lte: toDate },
        status: "SUCCESS",
        post: { businessId: { in: businessIds } },
      },
      select: {
        likesCount: true,
        commentsCount: true,
        sharesCount: true,
        reachCount: true,
        post: { select: { businessId: true } },
      },
    }),
  ])

  // Per-business summaries — latest health score per business
  const latestScoreByBusiness: Record<string, number | null> = {}
  healthScores.forEach((h) => {
    if (!(h.businessId in latestScoreByBusiness)) {
      latestScoreByBusiness[h.businessId] = h.score
    }
  })

  const businessSummaries = businesses.map((b) => {
    const bReviews = reviews.filter((r) => r.businessId === b.id)
    const avgRating =
      bReviews.length > 0
        ? bReviews.reduce((sum, r) => sum + r.starRating, 0) / bReviews.length
        : null
    const bPubs = publications.filter((p) => p.post.businessId === b.id)
    return {
      id: b.id,
      name: b.name,
      healthScore: latestScoreByBusiness[b.id] ?? null,
      reviewCount: bReviews.length,
      avgRating: avgRating !== null ? Math.round(avgRating * 10) / 10 : null,
      totalPublications: bPubs.length,
      totalEngagement: bPubs.reduce(
        (sum, p) => sum + p.likesCount + p.commentsCount + p.sharesCount,
        0
      ),
    }
  })

  const totalReviews = reviews.length
  const avgRatingOverall =
    totalReviews > 0
      ? reviews.reduce((sum, r) => sum + r.starRating, 0) / totalReviews
      : 0
  const scoredBusinesses = businessSummaries.filter((b) => b.healthScore !== null)
  const avgHealthScore =
    scoredBusinesses.length > 0
      ? scoredBusinesses.reduce((sum, b) => sum + (b.healthScore ?? 0), 0) / scoredBusinesses.length
      : 0

  return NextResponse.json({
    data: {
      period: { from: fromDate.toISOString(), to: toDate.toISOString(), days: diffDays },
      businesses: businessSummaries,
      aggregate: {
        businessCount: businesses.length,
        totalReviews,
        avgRating: Math.round(avgRatingOverall * 10) / 10,
        totalPublications: publications.length,
        avgHealthScore: Math.round(avgHealthScore),
      },
    },
  })
})
