import { db } from "@/lib/db"
import { env } from "@/lib/env"
import { computeHealthScore, type BusinessSnapshot } from "./compute"

// ---------------------------------------------------------------------------
// Build a BusinessSnapshot from the database for a given businessId.
// ---------------------------------------------------------------------------

export async function buildSnapshot(businessId: string): Promise<BusinessSnapshot> {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

  const [business, reviewAgg, recentPostCount, keywordCount] = await Promise.all([
    db.businessProfile.findUnique({ where: { id: businessId } }),
    db.review.aggregate({
      where: { businessId },
      _count: { id: true },
      _avg: { starRating: true },
    }),
    db.postPublication.count({
      where: {
        post: { businessId },
        status: "SUCCESS",
        publishedAt: { gte: thirtyDaysAgo },
      },
    }),
    db.businessKeyword.count({ where: { businessId } }),
  ])

  if (!business) throw new Error(`Business ${businessId} not found`)

  // photos JSON structure written by syncPhotos / syncInsights:
  // { items: [...], count: N, _insights: { desktopSearchImpressions28d, ... } }
  const photosRaw = business.photos as Record<string, unknown> | null
  let photoCount = 0
  if (photosRaw) {
    if (typeof photosRaw.count === "number") {
      photoCount = photosRaw.count
    } else if (Array.isArray(photosRaw.items)) {
      photoCount = (photosRaw.items as unknown[]).length
    }
  }

  // Sum all four impression types for a comprehensive local-visibility signal
  const insights = photosRaw?._insights as Record<string, number> | undefined
  const totalImpressions28d = insights
    ? (insights.desktopSearchImpressions28d ?? 0) +
      (insights.mobileSearchImpressions28d ?? 0) +
      (insights.desktopMapsImpressions28d ?? 0) +
      (insights.mobileMapsImpressions28d ?? 0)
    : null

  return {
    name: business.name,
    address: business.address,
    phone: business.phone,
    websiteUrl: business.websiteUrl,
    category: business.category,
    description: business.description,
    businessHours: business.businessHours as Record<string, unknown> | null,
    photoCount,
    reviewCount: reviewAgg._count.id,
    averageRating: reviewAgg._avg.starRating ?? 0,
    recentPostCount,
    keywordCount,
    totalImpressions28d,
  }
}

// ---------------------------------------------------------------------------
// n8n health-score webhook types
// ---------------------------------------------------------------------------

interface N8nHealthScorePayload {
  business_name: string | null
  business_type: string | null
  location: string | null
  profile_json: {
    description: string | null
    phone: string | null
    website: string | null
    address: string | null
    working_hours: string | null
    photos_count: number
    reviews_count: number
    avg_rating: number
    review_response_rate: number
    posts_last_30_days: number
    services: string[]
    has_website: boolean
  }
}

interface N8nHealthScoreResponse {
  current_score?: number
  rating_label?: string
  factor_breakdown?: Array<{
    factor: string
    weight: number
    score: number
    max: number
    notes: string
  }>
}

// ---------------------------------------------------------------------------
// Compute and persist a new HealthScore row after each GBP sync.
// When N8N_WEBHOOK_URL is set the snapshot is also sent to the AI scoring
// webhook; its score and factor breakdown replace the local values.
// ---------------------------------------------------------------------------

export async function persistHealthScore(businessId: string): Promise<void> {
  const snapshot = await buildSnapshot(businessId)
  const local = computeHealthScore(snapshot)

  let finalScore = local.score
  let finalBreakdown: object[] = local.factorBreakdown as object[]
  let finalRecommendations: object[] = local.recommendations as object[]

  if (env.N8N_WEBHOOK_URL) {
    try {
      // Extra queries needed for review_response_rate and services
      const [repliedCount, primaryKeywords] = await Promise.all([
        db.review.count({ where: { businessId, replyStatus: "REPLIED" } }),
        db.businessKeyword.findMany({
          where: { businessId, isPrimary: true },
          select: { keyword: true },
          take: 10,
        }),
      ])

      const reviewResponseRate =
        snapshot.reviewCount > 0
          ? Math.round((repliedCount / snapshot.reviewCount) * 100)
          : 0

      const services =
        primaryKeywords.length > 0
          ? primaryKeywords.map((k) => k.keyword)
          : snapshot.category
          ? [snapshot.category]
          : []

      const payload: N8nHealthScorePayload = {
        business_name: snapshot.name,
        business_type: snapshot.category,
        location: snapshot.address,
        profile_json: {
          description: snapshot.description,
          phone: snapshot.phone,
          website: snapshot.websiteUrl,
          address: snapshot.address,
          working_hours: snapshot.businessHours
            ? JSON.stringify(snapshot.businessHours)
            : null,
          photos_count: snapshot.photoCount,
          reviews_count: snapshot.reviewCount,
          avg_rating: snapshot.averageRating,
          review_response_rate: reviewResponseRate,
          posts_last_30_days: snapshot.recentPostCount,
          services,
          has_website: !!snapshot.websiteUrl,
        },
      }

      const res = await fetch(`${env.N8N_WEBHOOK_URL}/gbp-health-score`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      })

      if (res.ok) {
        const n8n = (await res.json()) as N8nHealthScoreResponse
        if (typeof n8n.current_score === "number") {
          finalScore = n8n.current_score
        }
        if (Array.isArray(n8n.factor_breakdown) && n8n.factor_breakdown.length > 0) {
          finalBreakdown = n8n.factor_breakdown
        }
      } else {
        console.error(
          `[health-score] n8n webhook returned ${res.status} — using local score`
        )
      }
    } catch (err) {
      console.error("[health-score] n8n webhook failed — using local score:", err)
    }
  }

  await db.healthScore.create({
    data: {
      businessId,
      score: finalScore,
      profileCompletenessScore: local.profileCompletenessScore,
      reviewScore: local.reviewScore,
      photoScore: local.photoScore,
      postFrequencyScore: local.postFrequencyScore,
      keywordPresenceScore: local.keywordPresenceScore,
      localSeoScore: local.localSeoScore,
      factorBreakdown: finalBreakdown,
      recommendations: finalRecommendations,
    },
  })
}
