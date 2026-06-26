import { useQuery } from "@tanstack/react-query"
import type { FactorBreakdown, Recommendation } from "@/lib/health-score/compute"

export interface HealthScoreData {
  id: string
  businessId: string
  score: number
  profileCompletenessScore: number
  reviewScore: number
  photoScore: number
  postFrequencyScore: number
  keywordPresenceScore: number
  localSeoScore: number
  factorBreakdown: FactorBreakdown[]
  recommendations: Recommendation[]
  computedAt: string
}

export interface HealthScoreHistoryEntry {
  id: string
  score: number
  profileCompletenessScore: number | null
  reviewScore: number | null
  photoScore: number | null
  postFrequencyScore: number | null
  keywordPresenceScore: number | null
  localSeoScore: number | null
  computedAt: string
}

interface ApiResponse<T> {
  data: T
  meta?: { count: number }
  error?: string
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

export function useHealthScore(businessId: string) {
  return useQuery<HealthScoreData | null>({
    queryKey: ["health-score", businessId],
    queryFn: () => fetchJson<HealthScoreData | null>(`/api/businesses/${businessId}/health-score`),
    enabled: Boolean(businessId),
    staleTime: 30_000,
  })
}

export function useHealthScoreHistory(businessId: string) {
  return useQuery<HealthScoreHistoryEntry[]>({
    queryKey: ["health-score-history", businessId],
    queryFn: () =>
      fetchJson<HealthScoreHistoryEntry[]>(
        `/api/businesses/${businessId}/health-score/history`
      ),
    enabled: Boolean(businessId),
  })
}
