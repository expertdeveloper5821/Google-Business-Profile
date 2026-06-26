"use client"

import { useState, useEffect, useRef } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { useAudits, useTriggerAudit, type AuditSummary } from "@/lib/hooks/use-audits"
import { Badge } from "@/components/ui/badge"
import { useQueryClient } from "@tanstack/react-query"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "COMPLETED": return "default"
    case "PENDING":
    case "PROCESSING": return "secondary"
    case "FAILED":
    case "TIMEOUT": return "destructive"
    default: return "outline"
  }
}

function scoreCell(score: number | null) {
  if (score === null) return <span className="text-gray-300">—</span>
  const color =
    score >= 70 ? "text-green-600" : score >= 40 ? "text-amber-600" : "text-red-600"
  return <span className={`font-semibold ${color}`}>{score}</span>
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

// ---------------------------------------------------------------------------
// SSE listener that refreshes the audit list when an audit_complete event fires
// ---------------------------------------------------------------------------

function useSseAuditUpdates(businessId: string, pendingJobId: string | null) {
  const queryClient = useQueryClient()
  const esRef = useRef<EventSource | null>(null)

  useEffect(() => {
    if (!pendingJobId) {
      esRef.current?.close()
      esRef.current = null
      return
    }

    const es = new EventSource(`/api/sse/${pendingJobId}`)
    esRef.current = es

    es.addEventListener("audit_complete", () => {
      queryClient.invalidateQueries({ queryKey: ["audits", businessId] })
      es.close()
      esRef.current = null
    })

    // Server closed the stream after 25 s — reopen once to keep polling
    es.addEventListener("timeout", () => {
      es.close()
      esRef.current = null
      // Brief delay then reopen (avoids tight loop if n8n is down)
      const t = window.setTimeout(() => {
        if (!esRef.current) {
          const es2 = new EventSource(`/api/sse/${pendingJobId}`)
          esRef.current = es2
          es2.addEventListener("audit_complete", () => {
            queryClient.invalidateQueries({ queryKey: ["audits", businessId] })
            es2.close()
            esRef.current = null
          })
          es2.addEventListener("timeout", () => {
            // Second timeout — stop polling to avoid hammering the server
            es2.close()
            esRef.current = null
          })
        }
      }, 2_000)
      return () => clearTimeout(t)
    })

    return () => {
      es.close()
      esRef.current = null
    }
  }, [pendingJobId, businessId, queryClient])
}

// ---------------------------------------------------------------------------
// Audit row
// ---------------------------------------------------------------------------

function AuditRow({ audit, businessId }: { audit: AuditSummary; businessId: string }) {
  const isPending = audit.status === "PENDING" || audit.status === "PROCESSING"

  return (
    <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <Badge variant={statusVariant(audit.status)}>{audit.status}</Badge>
          {isPending && (
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
          )}
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-gray-500">{formatDate(audit.createdAt)}</td>
      <td className="px-4 py-3 text-center">{scoreCell(audit.profileQualityScore)}</td>
      <td className="px-4 py-3 text-center">{scoreCell(audit.seoStrengthScore)}</td>
      <td className="px-4 py-3 text-center">{scoreCell(audit.reputationScore)}</td>
      <td className="px-4 py-3 text-center">{scoreCell(audit.activityLevelScore)}</td>
      <td className="px-4 py-3 text-center">{scoreCell(audit.competitorPositionScore)}</td>
      <td className="px-4 py-3 text-right">
        {audit.status === "COMPLETED" ? (
          <Link
            href={`/dashboard/businesses/${businessId}/audits/${audit.id}`}
            className="text-sm text-indigo-600 hover:text-indigo-800 font-medium"
          >
            View report →
          </Link>
        ) : (
          <span className="text-sm text-gray-300">—</span>
        )}
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AuditsPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const { data: audits, isLoading, error } = useAudits(businessId)
  const trigger = useTriggerAudit(businessId)
  const [triggerError, setTriggerError] = useState<string | null>(null)
  const [pendingJobId, setPendingJobId] = useState<string | null>(null)

  useSseAuditUpdates(businessId, pendingJobId)

  // Clear pending job when the audit list shows it as completed
  useEffect(() => {
    if (!pendingJobId || !audits) return
    const job = audits.find((a) => a.id === pendingJobId)
    if (job && (job.status === "COMPLETED" || job.status === "FAILED")) {
      setPendingJobId(null)
    }
  }, [audits, pendingJobId])

  function handleTrigger() {
    setTriggerError(null)
    trigger.mutate(undefined, {
      onSuccess: ({ jobId }) => setPendingJobId(jobId),
      onError: (err) => setTriggerError(err.message),
    })
  }

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/dashboard/businesses"
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            ← Businesses
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">AI Business Audit</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            AI-powered analysis across 5 dimensions: profile quality, SEO, reputation, activity, and competitor position.
          </p>
        </div>
        <button
          onClick={handleTrigger}
          disabled={trigger.isPending || Boolean(pendingJobId)}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {trigger.isPending || pendingJobId ? "Running audit…" : "Run new audit"}
        </button>
      </div>

      {/* Trigger error */}
      {triggerError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {triggerError}
        </div>
      )}

      {/* Pending indicator */}
      {pendingJobId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          Audit is processing — this page updates automatically when complete.
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="space-y-2">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-12 bg-gray-100 rounded-lg animate-pulse" />
          ))}
        </div>
      )}

      {/* Error */}
      {error && !isLoading && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Failed to load audits: {error.message}
        </div>
      )}

      {/* Audit table */}
      {audits && audits.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-600">Status</th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">Date</th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">Profile</th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">SEO</th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">Reputation</th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">Activity</th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">Competitor</th>
                <th className="px-4 py-3 text-right font-medium text-gray-600">Report</th>
              </tr>
            </thead>
            <tbody>
              {audits.map((audit) => (
                <AuditRow key={audit.id} audit={audit} businessId={businessId} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Empty state */}
      {audits && audits.length === 0 && (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-16 flex flex-col items-center gap-3">
          <p className="text-gray-400 text-sm">No audits yet.</p>
          <button
            onClick={handleTrigger}
            disabled={trigger.isPending}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            Run first audit
          </button>
        </div>
      )}
    </div>
  )
}
