import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import type { Prisma } from "@prisma/client"

export interface AuditSummary {
  id: string
  status: string
  triggerType: string
  summary: string | null
  profileQualityScore: number | null
  seoStrengthScore: number | null
  reputationScore: number | null
  activityLevelScore: number | null
  competitorPositionScore: number | null
  createdAt: string
  completedAt: string | null
  expiresAt: string
}

export interface AuditDetail extends AuditSummary {
  businessId: string
  triggeredBy: string
  n8nExecutionId: string | null
  findings: Prisma.JsonValue | null
  actionItems: Prisma.JsonValue | null
  competitorData: Prisma.JsonValue | null
}

interface ApiResponse<T> {
  data: T
  meta?: { count: number }
  error?: string
  code?: string
  nextAvailableAt?: string
  upgradeTarget?: string
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const json = (await res.json()) as ApiResponse<T>
  if (!res.ok) throw new Error(json.error ?? "Request failed")
  return json.data
}

export function useAudits(businessId: string) {
  return useQuery<AuditSummary[]>({
    queryKey: ["audits", businessId],
    queryFn: () => fetchJson<AuditSummary[]>(`/api/businesses/${businessId}/audits`),
    enabled: Boolean(businessId),
  })
}

export function useAudit(businessId: string, auditId: string) {
  return useQuery<AuditDetail>({
    queryKey: ["audit", businessId, auditId],
    queryFn: () =>
      fetchJson<AuditDetail>(`/api/businesses/${businessId}/audits/${auditId}`),
    enabled: Boolean(businessId) && Boolean(auditId),
  })
}

export function useTriggerAudit(businessId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ jobId: string }, Error>({
    mutationFn: async () => {
      const res = await fetch(`/api/businesses/${businessId}/audits`, { method: "POST" })
      const json = (await res.json()) as ApiResponse<{ jobId: string }>
      if (!res.ok) {
        const err = new Error(json.error ?? "Failed to trigger audit") as Error & {
          code?: string
          nextAvailableAt?: string
          upgradeTarget?: string
        }
        err.code = json.code
        err.nextAvailableAt = json.nextAvailableAt
        err.upgradeTarget = json.upgradeTarget
        throw err
      }
      return json.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["audits", businessId] })
    },
  })
}
