import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface KeywordItem {
  keyword: string
  intent: "informational" | "navigational" | "transactional" | "local"
  difficulty: number
  volume: number
  type: "local" | "long-tail" | "gbp-specific" | "competitor" | "general"
}

export interface ResearchJob {
  id: string
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED"
  keywords: KeywordItem[] | null
  n8nExecutionId: string | null
  createdAt: string
}

export interface SavedKeyword {
  id: string
  keyword: string
  intent: string | null
  difficultyScore: number | null
  monthlyVolume: number | null
  isPrimary: boolean
  createdAt: string
}

// ---------------------------------------------------------------------------
// Saved keywords
// ---------------------------------------------------------------------------

export function useSavedKeywords(businessId: string) {
  return useQuery<{ data: SavedKeyword[]; meta: { count: number } }>({
    queryKey: ["keywords", businessId],
    queryFn: async () => {
      const res = await fetch(`/api/businesses/${businessId}/keywords`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Failed to load keywords.")
      }
      return res.json()
    },
  })
}

export function useAddKeywords(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (
      keywords: Array<{
        keyword: string
        intent?: string
        difficultyScore?: number
        monthlyVolume?: number
        isPrimary?: boolean
      }>
    ) => {
      const res = await fetch(`/api/businesses/${businessId}/keywords`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Failed to add keywords.")
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords", businessId] })
    },
  })
}

export function useDeleteKeyword(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (keywordId: string) => {
      const res = await fetch(`/api/businesses/${businessId}/keywords/${keywordId}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Failed to delete keyword.")
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["keywords", businessId] })
    },
  })
}

// ---------------------------------------------------------------------------
// Research trigger & polling
// ---------------------------------------------------------------------------

export function useTriggerResearch(businessId: string) {
  return useMutation({
    mutationFn: async (): Promise<{ data: { jobId: string } }> => {
      const res = await fetch(`/api/businesses/${businessId}/keywords/research`, {
        method: "POST",
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Failed to trigger keyword research.")
      }
      return res.json()
    },
  })
}

export function useResearchJob(businessId: string, researchId: string | null) {
  return useQuery<{ data: ResearchJob }>({
    queryKey: ["keyword-research", businessId, researchId],
    queryFn: async () => {
      const res = await fetch(`/api/businesses/${businessId}/keywords/research/${researchId}`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? "Failed to fetch research status.")
      }
      return res.json()
    },
    enabled: !!researchId,
    refetchInterval: (query) => {
      const status = query.state.data?.data?.status
      return status === "PENDING" || status === "PROCESSING" ? 3000 : false
    },
  })
}
