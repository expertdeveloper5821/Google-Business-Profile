import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AgentRunSummary {
  id: string
  status: "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED"
  weekStart: string
  keywordsFound: number | null
  contentPieces: number | null
  healthScoreDelta: number | null
  summary: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
}

export interface SkippedStep {
  step: string
  error: string
}

export interface AgentRunDetail extends AgentRunSummary {
  skippedSteps: SkippedStep[] | null
  n8nExecutionId: string | null
  auditReport: {
    id: string
    status: string
    summary: string | null
    createdAt: string
  } | null
}

export interface AgentStatus {
  agentEnabled: boolean
}

// ---------------------------------------------------------------------------
// Shared fetch helpers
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

async function patchJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export function useAgentStatus(businessId: string) {
  return useQuery<AgentStatus>({
    queryKey: ["agent-status", businessId],
    queryFn: () => fetchJson<AgentStatus>(`/api/businesses/${businessId}/agent`),
    enabled: Boolean(businessId),
    staleTime: 30_000,
  })
}

export function useAgentRuns(businessId: string) {
  return useQuery<AgentRunSummary[]>({
    queryKey: ["agent-runs", businessId],
    queryFn: () =>
      fetchJson<AgentRunSummary[]>(`/api/businesses/${businessId}/agent/runs`),
    enabled: Boolean(businessId),
    staleTime: 30_000,
  })
}

export function useAgentRun(businessId: string, runId: string | null) {
  return useQuery<AgentRunDetail>({
    queryKey: ["agent-run", businessId, runId],
    queryFn: () =>
      fetchJson<AgentRunDetail>(
        `/api/businesses/${businessId}/agent/runs/${runId}`
      ),
    enabled: Boolean(businessId && runId),
    staleTime: 30_000,
  })
}

export function useAgentToggle(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<AgentStatus, Error, boolean>({
    mutationFn: (enabled: boolean) =>
      patchJson<AgentStatus>(`/api/businesses/${businessId}/agent`, { enabled }),
    onSuccess: (data) => {
      queryClient.setQueryData(["agent-status", businessId], data)
      void queryClient.invalidateQueries({ queryKey: ["agent-runs", businessId] })
    },
  })
}
