import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

const MIN_DAYS = 7
const MAX_DAYS = 365

function parseDate(value: string | null): Date | null {
  if (!value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

async function getAuthorizedBusiness(businessId: string, userId: string, role: string) {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
    select: { id: true, ownerId: true, agencyId: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
}

export const GET = requirePermission<Ctx>("analytics:read")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const url = new URL(req.url)
  const fromParam = url.searchParams.get("from")
  const toParam = url.searchParams.get("to")

  const now = new Date()
  const toDate = parseDate(toParam) ?? now
  const fromDate = parseDate(fromParam) ?? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < MIN_DAYS) {
    return NextResponse.json(
      { error: `Date range must be at least ${MIN_DAYS} days.` },
      { status: 400 }
    )
  }
  if (diffDays > MAX_DAYS) {
    return NextResponse.json(
      { error: `Date range cannot exceed ${MAX_DAYS} days.` },
      { status: 400 }
    )
  }

  const [healthScores, reviews, publications, audits] = await Promise.all([
    db.healthScore.findMany({
      where: { businessId: id, computedAt: { gte: fromDate, lte: toDate } },
      orderBy: { computedAt: "asc" },
      select: { score: true, computedAt: true },
    }),
    db.review.findMany({
      where: { businessId: id, reviewDate: { gte: fromDate, lte: toDate } },
      select: { starRating: true, reviewDate: true, replyStatus: true },
    }),
    db.postPublication.findMany({
      where: {
        publishedAt: { gte: fromDate, lte: toDate },
        status: "SUCCESS",
        post: { businessId: id },
      },
      select: {
        platform: true,
        likesCount: true,
        commentsCount: true,
        sharesCount: true,
        reachCount: true,
        publishedAt: true,
      },
    }),
    db.auditReport.findMany({
      where: {
        businessId: id,
        status: "COMPLETED",
        createdAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        createdAt: true,
        profileQualityScore: true,
        seoStrengthScore: true,
        reputationScore: true,
        activityLevelScore: true,
        competitorPositionScore: true,
        actionItems: true,
      },
    }),
  ])

  // Review aggregations
  const totalReviews = reviews.length
  const avgRating =
    totalReviews > 0
      ? reviews.reduce((sum, r) => sum + r.starRating, 0) / totalReviews
      : 0
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const newThisWeek = reviews.filter((r) => new Date(r.reviewDate) >= oneWeekAgo).length

  const byRating: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  reviews.forEach((r) => { byRating[r.starRating] = (byRating[r.starRating] ?? 0) + 1 })

  const reviewsByWeek: Record<string, number> = {}
  reviews.forEach((r) => {
    const d = new Date(r.reviewDate)
    const weekStart = new Date(d)
    weekStart.setDate(d.getDate() - d.getDay())
    const key = weekStart.toISOString().slice(0, 10)
    reviewsByWeek[key] = (reviewsByWeek[key] ?? 0) + 1
  })

  // Publication aggregations by platform
  type PlatformStats = { count: number; likes: number; comments: number; shares: number; reach: number }
  const platformMap: Record<string, PlatformStats> = {}
  publications.forEach((p) => {
    if (!platformMap[p.platform]) {
      platformMap[p.platform] = { count: 0, likes: 0, comments: 0, shares: 0, reach: 0 }
    }
    platformMap[p.platform].count += 1
    platformMap[p.platform].likes += p.likesCount
    platformMap[p.platform].comments += p.commentsCount
    platformMap[p.platform].shares += p.sharesCount
    platformMap[p.platform].reach += p.reachCount
  })

  const postsByWeek: Record<string, number> = {}
  publications.forEach((p) => {
    const d = new Date(p.publishedAt)
    const weekStart = new Date(d)
    weekStart.setDate(d.getDate() - d.getDay())
    const key = weekStart.toISOString().slice(0, 10)
    postsByWeek[key] = (postsByWeek[key] ?? 0) + 1
  })

  return NextResponse.json({
    data: {
      period: { from: fromDate.toISOString(), to: toDate.toISOString(), days: diffDays },
      healthScoreTrend: healthScores.map((h) => ({
        date: h.computedAt.toISOString(),
        score: h.score,
      })),
      reviewStats: {
        total: totalReviews,
        avgRating: Math.round(avgRating * 10) / 10,
        newThisWeek,
        byRating,
        byWeek: Object.entries(reviewsByWeek)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, count]) => ({ week, count })),
      },
      postingStats: {
        totalPublications: publications.length,
        byPlatform: platformMap,
        byWeek: Object.entries(postsByWeek)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([week, count]) => ({ week, count })),
      },
      auditHistory: audits.map((a) => ({
        id: a.id,
        createdAt: a.createdAt.toISOString(),
        scores: {
          profileQuality: a.profileQualityScore,
          seoStrength: a.seoStrengthScore,
          reputation: a.reputationScore,
          activityLevel: a.activityLevelScore,
          competitorPosition: a.competitorPositionScore,
        },
        actionItemCount: Array.isArray(a.actionItems) ? (a.actionItems as unknown[]).length : 0,
      })),
    },
  })
})
