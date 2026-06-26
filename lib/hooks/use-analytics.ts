import { useQuery } from "@tanstack/react-query"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HealthScoreTrendPoint {
  date: string
  score: number
}

export interface ReviewStats {
  total: number
  avgRating: number
  newThisWeek: number
  byRating: Record<number, number>
  byWeek: Array<{ week: string; count: number }>
}

export interface PlatformStats {
  count: number
  likes: number
  comments: number
  shares: number
  reach: number
}

export interface PostingStats {
  totalPublications: number
  byPlatform: Record<string, PlatformStats>
  byWeek: Array<{ week: string; count: number }>
}

export interface AuditHistoryEntry {
  id: string
  createdAt: string
  scores: {
    profileQuality: number | null
    seoStrength: number | null
    reputation: number | null
    activityLevel: number | null
    competitorPosition: number | null
  }
  actionItemCount: number
}

export interface AnalyticsPeriod {
  from: string
  to: string
  days: number
}

export interface AnalyticsData {
  period: AnalyticsPeriod
  healthScoreTrend: HealthScoreTrendPoint[]
  reviewStats: ReviewStats
  postingStats: PostingStats
  auditHistory: AuditHistoryEntry[]
}

export interface BusinessSummary {
  id: string
  name: string | null
  healthScore: number | null
  reviewCount: number
  avgRating: number | null
  totalPublications: number
  totalEngagement: number
}

export interface AgencyAggregate {
  businessCount: number
  totalReviews: number
  avgRating: number
  totalPublications: number
  avgHealthScore: number
}

export interface AgencyAnalyticsData {
  period: AnalyticsPeriod
  businesses: BusinessSummary[]
  aggregate: AgencyAggregate | null
}

// ---------------------------------------------------------------------------
// Shared fetch helper
// ---------------------------------------------------------------------------

interface ApiResponse<T> {
  data: T
  error?: string
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

function buildDateParams(from: string, to: string) {
  return `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export function useAnalytics(businessId: string, from: string, to: string) {
  return useQuery<AnalyticsData>({
    queryKey: ["analytics", businessId, from, to],
    queryFn: () =>
      fetchJson<AnalyticsData>(
        `/api/businesses/${businessId}/analytics?${buildDateParams(from, to)}`
      ),
    enabled: Boolean(businessId && from && to),
    staleTime: 60_000,
  })
}

export function useAgencyAnalytics(from: string, to: string) {
  return useQuery<AgencyAnalyticsData>({
    queryKey: ["analytics-agency", from, to],
    queryFn: () =>
      fetchJson<AgencyAnalyticsData>(
        `/api/analytics/agency?${buildDateParams(from, to)}`
      ),
    enabled: Boolean(from && to),
    staleTime: 60_000,
  })
}
