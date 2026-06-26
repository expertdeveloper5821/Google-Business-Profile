import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface Business {
  id: string
  name: string | null
  address: string | null
  phone: string | null
  websiteUrl: string | null
  category: string | null
  description: string | null
  isActive: boolean
  agentEnabled: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateBusinessInput {
  name: string
  address?: string
  phone?: string
  websiteUrl?: string
  category?: string
  description?: string
}

interface ApiResponse<T> {
  data: T
  meta?: { count: number }
  error?: string
  code?: string
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

export function useBusinesses() {
  return useQuery<Business[]>({
    queryKey: ["businesses"],
    queryFn: () => fetchJson<Business[]>("/api/businesses"),
  })
}

export function useBusiness(id: string) {
  return useQuery<Business>({
    queryKey: ["businesses", id],
    queryFn: () => fetchJson<Business>(`/api/businesses/${id}`),
    enabled: Boolean(id),
  })
}

export function useCreateBusiness() {
  const queryClient = useQueryClient()
  return useMutation<Business, Error, CreateBusinessInput>({
    mutationFn: (data) =>
      fetchJson<Business>("/api/businesses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["businesses"] })
    },
  })
}

export function useUpdateBusiness(id: string) {
  const queryClient = useQueryClient()
  return useMutation<Business, Error, Partial<CreateBusinessInput>>({
    mutationFn: (data) =>
      fetchJson<Business>(`/api/businesses/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["businesses"] })
      queryClient.invalidateQueries({ queryKey: ["businesses", id] })
    },
  })
}

export function useDeleteBusiness() {
  const queryClient = useQueryClient()
  return useMutation<{ id: string; deleted: boolean }, Error, string>({
    mutationFn: (id) =>
      fetchJson<{ id: string; deleted: boolean }>(`/api/businesses/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["businesses"] })
    },
  })
}
