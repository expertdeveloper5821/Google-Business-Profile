"use client"

import { useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  useAgentStatus,
  useAgentRuns,
  useAgentRun,
  useAgentToggle,
  type AgentRunSummary,
  type AgentRunDetail,
  type SkippedStep,
} from "@/lib/hooks/use-agent"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function fmtWeek(dateStr: string) {
  const d = new Date(dateStr)
  const end = new Date(d)
  end.setDate(d.getDate() + 6)
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
}

function deltaLabel(delta: number | null) {
  if (delta === null) return "—"
  if (delta > 0) return `+${delta}`
  return String(delta)
}

function deltaColor(delta: number | null) {
  if (delta === null) return "text-gray-400"
  if (delta > 0) return "text-emerald-600"
  if (delta < 0) return "text-red-500"
  return "text-gray-500"
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  PENDING:   { label: "Pending",   className: "bg-gray-100 text-gray-600" },
  RUNNING:   { label: "Running",   className: "bg-blue-100 text-blue-700" },
  COMPLETED: { label: "Completed", className: "bg-emerald-100 text-emerald-700" },
  PARTIAL:   { label: "Partial",   className: "bg-amber-100 text-amber-700" },
  FAILED:    { label: "Failed",    className: "bg-red-100 text-red-600" },
}

// ---------------------------------------------------------------------------
// Confirm toggle dialog
// ---------------------------------------------------------------------------

interface ConfirmDialogProps {
  enabling: boolean
  onConfirm: () => void
  onCancel: () => void
  isPending: boolean
}

function ConfirmDialog({ enabling, onConfirm, onCancel, isPending }: ConfirmDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-2xl shadow-xl p-6 max-w-sm w-full mx-4">
        <h3 className="text-base font-semibold text-gray-900 mb-2">
          {enabling ? "Enable AI Marketing Agent?" : "Disable AI Marketing Agent?"}
        </h3>
        <p className="text-sm text-gray-500 mb-6">
          {enabling
            ? "The agent will run automatically each week, generating keyword research, content drafts, and an audit report for this business."
            : "The agent will stop running for this business. Any in-progress workflow will finish its current step, then halt (within 5 minutes)."}
        </p>
        <div className="flex gap-3 justify-end">
          <button
            onClick={onCancel}
            disabled={isPending}
            className="px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:border-gray-300 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={isPending}
            className={`px-4 py-2 text-sm font-medium rounded-lg disabled:opacity-50 ${
              enabling
                ? "bg-indigo-600 text-white hover:bg-indigo-700"
                : "bg-red-500 text-white hover:bg-red-600"
            }`}
          >
            {isPending ? "Saving…" : enabling ? "Enable" : "Disable"}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Run detail modal
// ---------------------------------------------------------------------------

interface RunDetailModalProps {
  businessId: string
  runId: string
  onClose: () => void
}

function RunDetailModal({ businessId, runId, onClose }: RunDetailModalProps) {
  const { data: run, isLoading, error } = useAgentRun(businessId, runId)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-2xl shadow-xl p-6 max-w-lg w-full mx-4 max-h-[80vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold text-gray-900">Run Details</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {isLoading && (
          <div className="space-y-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-8 bg-gray-100 rounded-lg animate-pulse" />
            ))}
          </div>
        )}

        {error && (
          <p className="text-sm text-red-600">Failed to load run details: {error.message}</p>
        )}

        {run && <RunDetailContent run={run} />}
      </div>
    </div>
  )
}

function RunDetailContent({ run }: { run: AgentRunDetail }) {
  const skipped = (run.skippedSteps ?? []) as SkippedStep[]
  const completedStepCount = skipped.length > 0 ? `Unknown (${skipped.length} skipped)` : "All steps"

  return (
    <div className="space-y-5">
      {/* Week + status */}
      <div className="flex items-center justify-between">
        <span className="text-sm text-gray-500">{fmtWeek(run.weekStart)}</span>
        <StatusBadge status={run.status} />
      </div>

      {/* Summary */}
      {run.summary && (
        <p className="text-sm text-gray-700 bg-gray-50 rounded-xl p-3">{run.summary}</p>
      )}

      {/* Metrics grid */}
      <div className="grid grid-cols-3 gap-3">
        <MetricTile
          label="Health Δ"
          value={deltaLabel(run.healthScoreDelta)}
          valueClass={deltaColor(run.healthScoreDelta)}
        />
        <MetricTile label="Keywords" value={run.keywordsFound !== null ? String(run.keywordsFound) : "—"} />
        <MetricTile label="Content Pieces" value={run.contentPieces !== null ? String(run.contentPieces) : "—"} />
      </div>

      {/* Steps */}
      <div>
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">
          Steps Completed
        </p>
        <p className="text-sm text-gray-700">{completedStepCount}</p>
      </div>

      {/* Skipped steps */}
      {skipped.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
            Skipped Steps
          </p>
          <div className="space-y-2">
            {skipped.map((s, i) => (
              <div
                key={i}
                className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2"
              >
                <p className="text-xs font-medium text-amber-700">{s.step}</p>
                <p className="text-xs text-amber-600 mt-0.5">{s.error}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Linked audit report */}
      {run.auditReport && (
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">
            Linked Audit Report
          </p>
          <div className="rounded-lg border border-gray-200 px-3 py-2 flex items-center justify-between">
            <span className="text-sm text-gray-700">
              {fmtDate(run.auditReport.createdAt)}
            </span>
            <Badge variant="outline" className="text-xs">{run.auditReport.status}</Badge>
          </div>
        </div>
      )}

      {/* Timing */}
      <div className="text-xs text-gray-400 space-y-1">
        {run.startedAt && <p>Started: {new Date(run.startedAt).toLocaleString()}</p>}
        {run.completedAt && <p>Completed: {new Date(run.completedAt).toLocaleString()}</p>}
      </div>
    </div>
  )
}

function MetricTile({
  label,
  value,
  valueClass = "text-gray-900",
}: {
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 text-center">
      <p className="text-xs text-gray-400 mb-1">{label}</p>
      <p className={`text-lg font-bold ${valueClass}`}>{value}</p>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_BADGE[status] ?? { label: status, className: "bg-gray-100 text-gray-600" }
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cfg.className}`}>
      {cfg.label}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Weekly summary notification banner
// ---------------------------------------------------------------------------

function WeeklySummaryBanner({ run }: { run: AgentRunSummary }) {
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) return null

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 flex items-start justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-indigo-900">
          Weekly agent run completed — {fmtWeek(run.weekStart)}
        </p>
        <p className="text-xs text-indigo-700 mt-0.5">
          {run.keywordsFound !== null && `${run.keywordsFound} keywords found · `}
          {run.contentPieces !== null && `${run.contentPieces} content pieces · `}
          Health score{" "}
          <span className={deltaColor(run.healthScoreDelta)}>
            {deltaLabel(run.healthScoreDelta)}
          </span>
        </p>
      </div>
      <button
        onClick={() => setDismissed(true)}
        className="text-indigo-400 hover:text-indigo-600 text-lg leading-none shrink-0"
        aria-label="Dismiss"
      >
        ×
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Run history table
// ---------------------------------------------------------------------------

function RunHistoryTable({
  runs,
  onViewDetail,
}: {
  runs: AgentRunSummary[]
  onViewDetail: (runId: string) => void
}) {
  if (runs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 py-12 flex items-center justify-center text-sm text-gray-400">
        No agent runs yet. Enable the agent to start the weekly workflow.
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 bg-gray-50">
            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
              Week
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
              Status
            </th>
            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">
              Health Δ
            </th>
            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">
              Keywords
            </th>
            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">
              Content
            </th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {runs.map((run) => (
            <tr key={run.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3 text-gray-700">{fmtWeek(run.weekStart)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={run.status} />
              </td>
              <td className={`px-4 py-3 text-right font-medium ${deltaColor(run.healthScoreDelta)}`}>
                {deltaLabel(run.healthScoreDelta)}
              </td>
              <td className="px-4 py-3 text-right text-gray-700">
                {run.keywordsFound !== null ? run.keywordsFound : "—"}
              </td>
              <td className="px-4 py-3 text-right text-gray-700">
                {run.contentPieces !== null ? run.contentPieces : "—"}
              </td>
              <td className="px-4 py-3 text-right">
                <button
                  onClick={() => onViewDetail(run.id)}
                  className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                >
                  Details
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Loading skeleton
// ---------------------------------------------------------------------------

function Skeleton() {
  return (
    <div className="space-y-4">
      <div className="h-10 bg-gray-100 rounded-xl animate-pulse w-48" />
      <div className="h-16 bg-gray-100 rounded-xl animate-pulse" />
      <div className="h-48 bg-gray-100 rounded-xl animate-pulse" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function AgentPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const { data: statusData, isLoading: statusLoading } = useAgentStatus(businessId)
  const { data: runs, isLoading: runsLoading, error: runsError } = useAgentRuns(businessId)
  const toggle = useAgentToggle(businessId)

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingEnabled, setPendingEnabled] = useState<boolean>(false)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)

  const agentEnabled = statusData?.agentEnabled ?? false

  // Find the most recently completed/partial run (within the last 7 days) for the banner
  const recentCompletedRun = runs?.find((r) => {
    if (r.status !== "COMPLETED" && r.status !== "PARTIAL") return false
    if (!r.completedAt) return false
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    return new Date(r.completedAt).getTime() >= sevenDaysAgo
  })

  function handleToggleClick() {
    setPendingEnabled(!agentEnabled)
    setConfirmOpen(true)
  }

  function handleConfirm() {
    toggle.mutate(pendingEnabled, {
      onSuccess: () => setConfirmOpen(false),
      onError: () => setConfirmOpen(false),
    })
  }

  const isLoading = statusLoading || runsLoading

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8">
      {/* Back link */}
      <div>
        <Link href="/dashboard/businesses" className="text-sm text-gray-500 hover:text-gray-700">
          ← Businesses
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">AI Marketing Agent</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Weekly automated workflow: keyword research, content generation, and GBP audit.
          </p>
        </div>

        {/* Enable / disable toggle */}
        {!isLoading && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-600">
              {agentEnabled ? "Agent enabled" : "Agent disabled"}
            </span>
            <button
              onClick={handleToggleClick}
              disabled={toggle.isPending}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${
                agentEnabled ? "bg-indigo-600" : "bg-gray-300"
              }`}
              role="switch"
              aria-checked={agentEnabled}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  agentEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        )}
      </div>

      {isLoading && <Skeleton />}

      {/* Toggle error */}
      {toggle.isError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Failed to update agent: {toggle.error.message}
        </div>
      )}

      {/* Weekly summary notification banner */}
      {recentCompletedRun && <WeeklySummaryBanner run={recentCompletedRun} />}

      {/* Agent status card */}
      {!isLoading && (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-3">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full ${
                agentEnabled ? "bg-emerald-400" : "bg-gray-300"
              }`}
            />
            <div>
              <p className="text-sm font-medium text-gray-800">
                {agentEnabled ? "Running weekly" : "Inactive"}
              </p>
              <p className="text-xs text-gray-400">
                {agentEnabled
                  ? "The agent processes this business automatically every week."
                  : "Enable the agent to start the weekly AI marketing workflow."}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Run history */}
      {!isLoading && (
        <section>
          <h2 className="text-base font-semibold text-gray-800 mb-3">Run History</h2>

          {runsError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              Failed to load run history: {runsError.message}
            </div>
          )}

          {!runsError && (
            <RunHistoryTable
              runs={runs ?? []}
              onViewDetail={(id) => setSelectedRunId(id)}
            />
          )}
        </section>
      )}

      {/* Confirmation dialog */}
      {confirmOpen && (
        <ConfirmDialog
          enabling={pendingEnabled}
          onConfirm={handleConfirm}
          onCancel={() => setConfirmOpen(false)}
          isPending={toggle.isPending}
        />
      )}

      {/* Run detail modal */}
      {selectedRunId && (
        <RunDetailModal
          businessId={businessId}
          runId={selectedRunId}
          onClose={() => setSelectedRunId(null)}
        />
      )}
    </div>
  )
}
