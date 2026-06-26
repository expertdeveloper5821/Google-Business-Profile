"use client"

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

export interface PostPublication {
  id: string
  platform: string
  platformPostId: string | null
  publishedAt: string
  status: string
  errorMessage: string | null
  likesCount: number
  commentsCount: number
  sharesCount: number
  reachCount: number
}

export interface ScheduledPost {
  id: string
  businessId: string
  title: string | null
  bodyText: string
  platforms: string[]
  scheduledAt: string
  status: string
  retryCount: number
  lastError: string | null
  metadata: unknown
  createdBy: string
  createdAt: string
  updatedAt: string
  publications: PostPublication[]
}

interface CreatePostInput {
  title?: string
  bodyText: string
  platforms: string[]
  scheduledAt: string
  status?: "DRAFT" | "SCHEDULED"
  metadata?: unknown
}

interface UpdatePostInput {
  postId: string
  fields: Partial<Omit<CreatePostInput, "status"> & { status: "DRAFT" | "SCHEDULED" }>
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data as T
}

export function usePosts(businessId: string, status?: string) {
  const url = status
    ? `/api/businesses/${businessId}/posts?status=${status}`
    : `/api/businesses/${businessId}/posts`
  return useQuery<ScheduledPost[]>({
    queryKey: ["posts", businessId, status ?? "all"],
    queryFn: () => apiFetch<ScheduledPost[]>(url),
  })
}

export function useCreatePost(businessId: string) {
  const qc = useQueryClient()
  return useMutation<ScheduledPost, Error, CreatePostInput>({
    mutationFn: (input) =>
      apiFetch<ScheduledPost>(`/api/businesses/${businessId}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["posts", businessId] })
    },
  })
}

export function useUpdatePost(businessId: string) {
  const qc = useQueryClient()
  return useMutation<ScheduledPost, Error, UpdatePostInput>({
    mutationFn: ({ postId, fields }) =>
      apiFetch<ScheduledPost>(`/api/businesses/${businessId}/posts/${postId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["posts", businessId] })
    },
  })
}

export function useDeletePost(businessId: string) {
  const qc = useQueryClient()
  return useMutation<{ deleted: boolean }, Error, { postId: string }>({
    mutationFn: ({ postId }) =>
      apiFetch<{ deleted: boolean }>(`/api/businesses/${businessId}/posts/${postId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["posts", businessId] })
    },
  })
}

export function usePublishPost(businessId: string) {
  const qc = useQueryClient()
  return useMutation<{ postId: string; status: string }, Error, { postId: string }>({
    mutationFn: ({ postId }) =>
      apiFetch<{ postId: string; status: string }>(
        `/api/businesses/${businessId}/posts/${postId}/publish`,
        { method: "POST" }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["posts", businessId] })
    },
  })
}
