import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface SocialConnection {
  id: string
  platform: "FACEBOOK" | "INSTAGRAM"
  platformPageId: string
  pageName: string | null
  pageImageUrl: string | null
  status: "CONNECTED" | "DISCONNECTED" | "EXPIRED"
  tokenExpiry: string | null
  lastSyncedAt: string | null
  createdAt: string
}

interface ApiResponse<T> {
  data: T
  error?: string
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

export function useSocialConnections(businessId: string) {
  return useQuery<{ connections: SocialConnection[] }>({
    queryKey: ["social-connections", businessId],
    queryFn: () =>
      fetchJson<{ connections: SocialConnection[] }>(
        `/api/businesses/${businessId}/social`
      ),
    enabled: Boolean(businessId),
    refetchInterval: 30_000,
  })
}

export function useFacebookConnect(businessId: string) {
  return useMutation<{ authUrl: string }, Error>({
    mutationFn: () =>
      fetchJson<{ authUrl: string }>(
        `/api/businesses/${businessId}/social/facebook/connect`,
        { method: "POST" }
      ),
  })
}

export function useInstagramConnect(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ connected: boolean; accountName: string }, Error>({
    mutationFn: () =>
      fetchJson<{ connected: boolean; accountName: string }>(
        `/api/businesses/${businessId}/social/instagram/connect`,
        { method: "POST" }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["social-connections", businessId] })
    },
  })
}

export function useSocialDisconnect(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ disconnected: boolean; platform: string }, Error, string>({
    mutationFn: (platform: string) =>
      fetchJson<{ disconnected: boolean; platform: string }>(
        `/api/businesses/${businessId}/social/${platform.toLowerCase()}/disconnect`,
        { method: "POST" }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["social-connections", businessId] })
    },
  })
}
