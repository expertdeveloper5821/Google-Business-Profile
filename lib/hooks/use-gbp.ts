import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface GbpSyncStatus {
  connected: boolean
  syncStatus: "PENDING" | "OK" | "ERROR" | "DISCONNECTED" | null
  syncError: string | null
  lastSyncedAt: string | null
  gbpLocationId: string | null
  connectedAt: string | null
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

export function useGbpSyncStatus(businessId: string, enabled = true) {
  return useQuery<GbpSyncStatus>({
    queryKey: ["gbp-sync-status", businessId],
    queryFn: () =>
      fetchJson<GbpSyncStatus>(`/api/businesses/${businessId}/gbp/sync-status`),
    enabled: Boolean(businessId) && enabled,
    // Stop polling when there is nothing actionable to watch:
    // - DISCONNECTED: no connection, no point refreshing
    // - ERROR: broken, user must take action — poll slowly just in case they fix it
    // - PENDING: actively syncing, poll quickly
    // - OK: stable, poll at normal cadence
    refetchInterval: (query) => {
      const status = (query.state.data as GbpSyncStatus | undefined)?.syncStatus
      if (!status || status === "DISCONNECTED") return false
      if (status === "ERROR") return false
      if (status === "PENDING") return 5_000
      return 30_000
    },
  })
}

export function useGbpConnect(businessId: string) {
  return useMutation<{ authUrl: string }, Error>({
    mutationFn: () =>
      fetchJson<{ authUrl: string }>(
        `/api/businesses/${businessId}/gbp/connect`,
        { method: "POST" }
      ),
  })
}

export function useGbpSync(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<GbpSyncStatus, Error>({
    mutationFn: () =>
      fetchJson<GbpSyncStatus>(
        `/api/businesses/${businessId}/gbp/sync`,
        { method: "POST" }
      ),
    onSuccess: (data) => {
      // Immediately update the cached sync-status with the fresh result
      queryClient.setQueryData(["gbp-sync-status", businessId], data)
    },
  })
}

export function useGbpDisconnect(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ disconnected: boolean }, Error>({
    mutationFn: () =>
      fetchJson<{ disconnected: boolean }>(
        `/api/businesses/${businessId}/gbp/disconnect`,
        { method: "POST" }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gbp-sync-status", businessId] })
    },
  })
}
