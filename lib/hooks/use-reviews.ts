import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface Review {
  id: string
  gbpReviewId: string
  reviewerName: string | null
  starRating: number
  reviewText: string | null
  reviewDate: string
  replyText: string | null
  replyDate: string | null
  replyStatus: "UNREPLIED" | "REPLIED" | "AUTO_REPLY_FAILED"
  autoReplyEnabled: boolean
  createdAt: string
}

export interface ReviewsPage {
  data: Review[]
  meta: { total: number; page: number; pageSize: number; totalPages: number }
}

export interface ReviewFilters {
  starRating?: number | null
  replyStatus?: "UNREPLIED" | "REPLIED" | "AUTO_REPLY_FAILED" | null
  dateFrom?: string | null
  dateTo?: string | null
  page?: number
  pageSize?: number
}

interface ApiResponse<T> {
  data: T
  meta?: ReviewsPage["meta"]
  error?: string
}

function buildQueryString(filters: ReviewFilters): string {
  const p = new URLSearchParams()
  if (filters.starRating) p.set("starRating", String(filters.starRating))
  if (filters.replyStatus) p.set("replyStatus", filters.replyStatus)
  if (filters.dateFrom) p.set("dateFrom", filters.dateFrom)
  if (filters.dateTo) p.set("dateTo", filters.dateTo)
  if (filters.page && filters.page > 1) p.set("page", String(filters.page))
  if (filters.pageSize) p.set("pageSize", String(filters.pageSize))
  const qs = p.toString()
  return qs ? `?${qs}` : ""
}

export function useReviews(businessId: string, filters: ReviewFilters = {}) {
  return useQuery<ReviewsPage>({
    queryKey: ["reviews", businessId, filters],
    queryFn: async () => {
      const qs = buildQueryString(filters)
      const res = await fetch(`/api/businesses/${businessId}/reviews${qs}`)
      const json = (await res.json()) as ApiResponse<Review[]>
      if (!res.ok) throw new Error(json.error ?? "Failed to load reviews")
      return { data: json.data, meta: json.meta! }
    },
    enabled: Boolean(businessId),
  })
}

export function useSubmitReply(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<
    { reviewId: string; replyText: string; replyDate: string; replyStatus: string },
    Error,
    { reviewId: string; replyText: string }
  >({
    mutationFn: async ({ reviewId, replyText }) => {
      const res = await fetch(
        `/api/businesses/${businessId}/reviews/${reviewId}/reply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ replyText }),
        }
      )
      const json = (await res.json()) as ApiResponse<{
        reviewId: string
        replyText: string
        replyDate: string
        replyStatus: string
      }> & { count?: number; max?: number; draft?: string }
      if (!res.ok) {
        const msg =
          json.count !== undefined
            ? `Reply is ${json.count} characters (max ${json.max}).`
            : (json.error ?? "Failed to submit reply")
        throw Object.assign(new Error(msg), { draft: json.draft })
      }
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reviews", businessId] })
    },
  })
}

export function useRequestAiReply(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ jobId: string; reviewId: string }, Error, { reviewId: string }>({
    mutationFn: async ({ reviewId }) => {
      const res = await fetch(
        `/api/businesses/${businessId}/reviews/${reviewId}/ai-reply`,
        { method: "POST" }
      )
      const json = (await res.json()) as ApiResponse<{ jobId: string; reviewId: string }>
      if (!res.ok) throw new Error(json.error ?? "Failed to request AI reply")
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reviews", businessId] })
    },
  })
}

export function useToggleAutoReply(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ autoReplyEnabled: boolean }, Error, { enabled: boolean }>({
    mutationFn: async ({ enabled }) => {
      const res = await fetch(
        `/api/businesses/${businessId}/reviews/auto-reply`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled }),
        }
      )
      const json = (await res.json()) as ApiResponse<{ autoReplyEnabled: boolean }>
      if (!res.ok) throw new Error(json.error ?? "Failed to update auto-reply setting")
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reviews", businessId] })
    },
  })
}
