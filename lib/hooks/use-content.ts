import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface ContentDraft {
  id: string
  prompt: string
  status: "PENDING" | "COMPLETED" | "FAILED"
  gbpPost: string | null
  facebookPost: string | null
  instagramCaption: string | null
  hashtags: string[]
  cta: string | null
  previousJobId: string | null
  createdAt: string
  updatedAt: string
}

interface ApiResponse<T> {
  data: T
  meta?: { count: number }
  error?: string
  code?: string
  upgradeTarget?: string
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

export function useContentDrafts(businessId: string) {
  return useQuery<ContentDraft[]>({
    queryKey: ["content-drafts", businessId],
    queryFn: () =>
      fetchJson<ContentDraft[]>(`/api/businesses/${businessId}/content/drafts`),
    enabled: Boolean(businessId),
  })
}

export function useGenerateContent(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ jobId: string }, Error & { code?: string; upgradeTarget?: string }, { prompt: string }>({
    mutationFn: async ({ prompt }) => {
      const res = await fetch(`/api/businesses/${businessId}/content/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      })
      const json = (await res.json()) as ApiResponse<{ jobId: string }>
      if (!res.ok) {
        const err = new Error(json.error ?? "Failed to generate content") as Error & {
          code?: string
          upgradeTarget?: string
        }
        err.code = json.code
        err.upgradeTarget = json.upgradeTarget
        throw err
      }
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-drafts", businessId] })
    },
  })
}

export function useRegenerateContent(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<
    { jobId: string },
    Error & { code?: string; upgradeTarget?: string },
    { prompt: string; previousJobId: string }
  >({
    mutationFn: async ({ prompt, previousJobId }) => {
      const res = await fetch(`/api/businesses/${businessId}/content/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, previousJobId }),
      })
      const json = (await res.json()) as ApiResponse<{ jobId: string }>
      if (!res.ok) {
        const err = new Error(json.error ?? "Failed to regenerate content") as Error & {
          code?: string
          upgradeTarget?: string
        }
        err.code = json.code
        err.upgradeTarget = json.upgradeTarget
        throw err
      }
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-drafts", businessId] })
    },
  })
}

export function useUpdateDraft(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<
    ContentDraft,
    Error,
    { draftId: string; fields: Partial<Omit<ContentDraft, "id" | "status" | "createdAt" | "updatedAt">> }
  >({
    mutationFn: async ({ draftId, fields }) => {
      const res = await fetch(
        `/api/businesses/${businessId}/content/drafts/${draftId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fields),
        }
      )
      const json = (await res.json()) as ApiResponse<ContentDraft>
      if (!res.ok) throw new Error(json.error ?? "Failed to update draft")
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-drafts", businessId] })
    },
  })
}

export function useDeleteDraft(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { draftId: string }>({
    mutationFn: async ({ draftId }) => {
      const res = await fetch(
        `/api/businesses/${businessId}/content/drafts/${draftId}`,
        { method: "DELETE" }
      )
      if (!res.ok) {
        const json = (await res.json()) as ApiResponse<unknown>
        throw new Error(json.error ?? "Failed to delete draft")
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["content-drafts", businessId] })
    },
  })
}
