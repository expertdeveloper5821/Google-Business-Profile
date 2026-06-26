"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  useSavedKeywords,
  useAddKeywords,
  useDeleteKeyword,
  useTriggerResearch,
  useResearchJob,
  type KeywordItem,
  type SavedKeyword,
} from "@/lib/hooks/use-keywords"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function intentVariant(
  intent: string | null
): "default" | "secondary" | "destructive" | "outline" {
  switch (intent) {
    case "transactional": return "default"
    case "local": return "secondary"
    case "informational": return "outline"
    case "navigational": return "outline"
    default: return "outline"
  }
}

function typeLabel(type: string): string {
  switch (type) {
    case "local": return "Local"
    case "long-tail": return "Long-tail"
    case "gbp-specific": return "GBP"
    case "competitor": return "Competitor"
    default: return "General"
  }
}

function difficultyColor(score: number | null): string {
  if (score === null) return "text-gray-400"
  if (score >= 70) return "text-red-600"
  if (score >= 40) return "text-amber-600"
  return "text-green-600"
}

// ---------------------------------------------------------------------------
// Research trigger panel
// ---------------------------------------------------------------------------

interface ResearchPanelProps {
  businessId: string
  onResults: (keywords: KeywordItem[]) => void
}

// Spec requires results within 15 s; allow 30 s before surfacing a timeout error.
const POLL_TIMEOUT_MS = 30_000

function ResearchPanel({ businessId, onResults }: ResearchPanelProps) {
  const [jobId, setJobId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)

  const trigger = useTriggerResearch(businessId)
  const job = useResearchJob(businessId, jobId)
  const jobData = job.data?.data

  // Stop polling and surface results/failure exactly once on terminal status.
  useEffect(() => {
    if (!jobData) return
    if (jobData.status === "COMPLETED" && jobData.keywords) {
      onResults(jobData.keywords)
      setJobId(null)
      setTimedOut(false)
    } else if (jobData.status === "FAILED") {
      setJobId(null)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobData?.status])

  // Kill the poll after POLL_TIMEOUT_MS if the job never reaches a terminal state.
  useEffect(() => {
    if (!jobId) return
    const timer = setTimeout(() => {
      setJobId(null)
      setTimedOut(true)
    }, POLL_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [jobId])

  function handleTrigger() {
    setError(null)
    setTimedOut(false)
    trigger.mutate(undefined, {
      onSuccess: ({ data }) => setJobId(data.jobId),
      onError: (err) => setError(err.message),
    })
  }

  function handleCancel() {
    setJobId(null)
    setTimedOut(false)
    setError(null)
  }

  const isPolling =
    trigger.isPending ||
    jobData?.status === "PENDING" ||
    jobData?.status === "PROCESSING"

  // jobId is non-null while polling is active (before timeout clears it)
  const isActive = !!jobId || trigger.isPending

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Keyword Research</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Discover local, long-tail, GBP-specific, and competitor keywords for your business.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {timedOut && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Research is taking longer than expected. Please try again.
        </p>
      )}

      {jobData?.status === "FAILED" && !timedOut && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Research failed. Please try again.
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          onClick={handleTrigger}
          disabled={isActive}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
        >
          {isPolling ? (
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
              Researching…
            </span>
          ) : (
            "Run Keyword Research"
          )}
        </button>

        {isActive && (
          <button
            onClick={handleCancel}
            className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Research results table
// ---------------------------------------------------------------------------

interface ResultsTableProps {
  keywords: KeywordItem[]
  selectedIds: Set<number>
  onToggle: (idx: number) => void
  onToggleAll: () => void
  onAddSelected: () => void
  addPending: boolean
  addError: string | null
  businessId: string
}

function ResultsTable({
  keywords,
  selectedIds,
  onToggle,
  onToggleAll,
  onAddSelected,
  addPending,
  addError,
  businessId,
}: ResultsTableProps) {
  function handleExport() {
    window.location.href = `/api/businesses/${businessId}/keywords/export`
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden space-y-0">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gray-50">
        <span className="text-sm font-medium text-gray-700">
          {keywords.length} keyword{keywords.length !== 1 ? "s" : ""} found
        </span>
        <div className="flex items-center gap-2">
          {addError && (
            <span className="text-xs text-red-500">{addError}</span>
          )}
          <button
            onClick={onAddSelected}
            disabled={addPending || selectedIds.size === 0}
            className="px-3 py-1.5 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {addPending ? "Adding…" : `Add selected (${selectedIds.size})`}
          </button>
          <button
            onClick={handleExport}
            className="px-3 py-1.5 border border-gray-200 text-gray-600 text-sm font-medium rounded-lg hover:border-indigo-300 hover:text-indigo-700 transition-colors"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Table header */}
      <div className="grid grid-cols-[2rem_1fr_8rem_6rem_6rem_6rem] gap-2 px-4 py-2 text-xs font-medium text-gray-500 border-b border-gray-100 bg-gray-50">
        <span>
          <input
            type="checkbox"
            checked={selectedIds.size === keywords.length && keywords.length > 0}
            onChange={onToggleAll}
            className="rounded border-gray-300"
          />
        </span>
        <span>Keyword</span>
        <span>Type</span>
        <span>Intent</span>
        <span>Difficulty</span>
        <span>Volume/mo</span>
      </div>

      {/* Rows */}
      {keywords.map((kw, idx) => (
        <div
          key={idx}
          className="grid grid-cols-[2rem_1fr_8rem_6rem_6rem_6rem] gap-2 items-center px-4 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition-colors"
        >
          <span>
            <input
              type="checkbox"
              checked={selectedIds.has(idx)}
              onChange={() => onToggle(idx)}
              className="rounded border-gray-300"
            />
          </span>
          <span className="text-sm text-gray-900 font-medium truncate">{kw.keyword}</span>
          <span>
            <span className="inline-block px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-600">
              {typeLabel(kw.type)}
            </span>
          </span>
          <span>
            <Badge variant={intentVariant(kw.intent)}>{kw.intent}</Badge>
          </span>
          <span className={`text-sm font-medium tabular-nums ${difficultyColor(kw.difficulty)}`}>
            {kw.difficulty}
          </span>
          <span className="text-sm text-gray-600 tabular-nums">
            {kw.volume >= 1000
              ? `${(kw.volume / 1000).toFixed(1)}k`
              : kw.volume}
          </span>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Saved keywords list
// ---------------------------------------------------------------------------

interface SavedListProps {
  keywords: SavedKeyword[]
  onDelete: (id: string) => void
  deletePending: boolean
}

function SavedList({ keywords, onDelete, deletePending }: SavedListProps) {
  if (keywords.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-white py-10 flex flex-col items-center gap-2">
        <p className="text-sm text-gray-400">No keywords saved yet.</p>
        <p className="text-xs text-gray-400">
          Run keyword research above and add keywords to your profile.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      <div className="grid grid-cols-[1fr_8rem_6rem_6rem_2.5rem] gap-2 px-4 py-2 text-xs font-medium text-gray-500 border-b border-gray-100 bg-gray-50">
        <span>Keyword</span>
        <span>Intent</span>
        <span>Difficulty</span>
        <span>Volume/mo</span>
        <span />
      </div>
      {keywords.map((kw) => (
        <div
          key={kw.id}
          className="grid grid-cols-[1fr_8rem_6rem_6rem_2.5rem] gap-2 items-center px-4 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition-colors"
        >
          <span className="text-sm text-gray-900 font-medium truncate">
            {kw.keyword}
            {kw.isPrimary && (
              <span className="ml-2 text-xs text-indigo-600 font-normal">Primary</span>
            )}
          </span>
          <span>
            {kw.intent ? (
              <Badge variant={intentVariant(kw.intent)}>{kw.intent}</Badge>
            ) : (
              <span className="text-xs text-gray-400">—</span>
            )}
          </span>
          <span className={`text-sm font-medium tabular-nums ${difficultyColor(kw.difficultyScore)}`}>
            {kw.difficultyScore ?? "—"}
          </span>
          <span className="text-sm text-gray-600 tabular-nums">
            {kw.monthlyVolume !== null
              ? kw.monthlyVolume >= 1000
                ? `${(kw.monthlyVolume / 1000).toFixed(1)}k`
                : kw.monthlyVolume
              : "—"}
          </span>
          <button
            onClick={() => onDelete(kw.id)}
            disabled={deletePending}
            className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-40 transition-colors text-sm"
            aria-label={`Delete ${kw.keyword}`}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function KeywordsPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const [researchResults, setResearchResults] = useState<KeywordItem[] | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [addError, setAddError] = useState<string | null>(null)

  const { data: savedData, isLoading: savedLoading, error: savedError } = useSavedKeywords(businessId)
  const addKeywords = useAddKeywords(businessId)
  const deleteKeyword = useDeleteKeyword(businessId)

  const savedKeywords = savedData?.data ?? []
  const savedCount = savedData?.meta.count ?? 0

  function handleResults(keywords: KeywordItem[]) {
    setResearchResults(keywords)
    setSelectedIds(new Set())
  }

  function toggleSelect(idx: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      next.has(idx) ? next.delete(idx) : next.add(idx)
      return next
    })
  }

  function toggleAll() {
    if (!researchResults) return
    setSelectedIds((prev) =>
      prev.size === researchResults.length
        ? new Set()
        : new Set(researchResults.map((_, i) => i))
    )
  }

  function handleAddSelected() {
    if (!researchResults) return
    setAddError(null)
    const toAdd = [...selectedIds].map((idx) => {
      const kw = researchResults[idx]
      return {
        keyword: kw.keyword,
        intent: kw.intent,
        difficultyScore: kw.difficulty,
        monthlyVolume: kw.volume,
      }
    })
    addKeywords.mutate(toAdd, {
      onSuccess: () => setSelectedIds(new Set()),
      onError: (err) => setAddError(err.message),
    })
  }

  function handleExportSaved() {
    window.location.href = `/api/businesses/${businessId}/keywords/export`
  }

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <Link
            href="/dashboard/businesses"
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            ← Businesses
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Keyword Research</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Discover and manage local SEO keywords for your GBP profile.
          </p>
        </div>
        {savedCount > 0 && (
          <span className="text-sm text-gray-400 mt-6">{savedCount} saved</span>
        )}
      </div>

      {/* Research trigger */}
      <ResearchPanel businessId={businessId} onResults={handleResults} />

      {/* Results table */}
      {researchResults && researchResults.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-gray-900 mb-3">Research Results</h2>
          <ResultsTable
            keywords={researchResults}
            selectedIds={selectedIds}
            onToggle={toggleSelect}
            onToggleAll={toggleAll}
            onAddSelected={handleAddSelected}
            addPending={addKeywords.isPending}
            addError={addError}
            businessId={businessId}
          />
        </section>
      )}

      {/* Saved keywords */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold text-gray-900">
            Saved Keywords
            {savedCount > 0 && (
              <span className="ml-2 text-sm font-normal text-gray-400">({savedCount} / 500)</span>
            )}
          </h2>
          {savedCount > 0 && (
            <button
              onClick={handleExportSaved}
              className="px-3 py-1.5 border border-gray-200 text-gray-600 text-sm font-medium rounded-lg hover:border-indigo-300 hover:text-indigo-700 transition-colors"
            >
              Export CSV
            </button>
          )}
        </div>

        {savedLoading && (
          <div className="space-y-2">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-12 bg-gray-100 rounded-xl animate-pulse" />
            ))}
          </div>
        )}

        {savedError && !savedLoading && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Failed to load keywords: {savedError.message}
          </div>
        )}

        {!savedLoading && (
          <SavedList
            keywords={savedKeywords}
            onDelete={(id) => deleteKeyword.mutate(id)}
            deletePending={deleteKeyword.isPending}
          />
        )}
      </section>
    </div>
  )
}
