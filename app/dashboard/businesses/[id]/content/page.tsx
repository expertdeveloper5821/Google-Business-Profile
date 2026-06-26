"use client"

import { useState, useEffect, useRef } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { useQueryClient } from "@tanstack/react-query"
import {
  useContentDrafts,
  useGenerateContent,
  useRegenerateContent,
  useUpdateDraft,
  useDeleteDraft,
  type ContentDraft,
} from "@/lib/hooks/use-content"
import { CONTENT_CHAR_LIMITS } from "@/lib/content/limits"

// ---------------------------------------------------------------------------
// Character counter
// ---------------------------------------------------------------------------

function CharCounter({ text, limit }: { text: string; limit: number }) {
  const remaining = limit - text.length
  const pct = text.length / limit
  const color =
    pct >= 1 ? "text-red-600" : pct >= 0.9 ? "text-amber-600" : "text-gray-400"
  return (
    <span className={`text-xs tabular-nums ${color}`}>
      {text.length}/{limit}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Credit meter
// ---------------------------------------------------------------------------

function CreditMeter({ used, limit }: { used: number; limit: number | null }) {
  if (limit === null) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <span className="inline-block h-2 w-2 rounded-full bg-green-500" />
        Unlimited AI credits
      </div>
    )
  }
  const pct = Math.min(used / limit, 1)
  const barColor =
    pct >= 1 ? "bg-red-500" : pct >= 0.8 ? "bg-amber-500" : "bg-indigo-500"

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>AI credits this month</span>
        <span className={pct >= 1 ? "text-red-600 font-semibold" : ""}>
          {used}/{limit}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct * 100}%` }}
        />
      </div>
      {pct >= 1 && (
        <p className="text-xs text-red-600">
          Limit reached.{" "}
          <Link href="/dashboard/billing" className="underline">
            Upgrade your plan
          </Link>{" "}
          for more credits.
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Content panel (single platform)
// ---------------------------------------------------------------------------

interface ContentPanelProps {
  label: string
  value: string | null
  limit: number
  draftId: string
  field: "gbpPost" | "facebookPost" | "instagramCaption" | "cta"
  onSave: (value: string) => void
  onRegenerate?: () => void
  isRegenerating?: boolean
}

function ContentPanel({
  label,
  value,
  limit,
  draftId: _draftId,
  field: _field,
  onSave,
  onRegenerate,
  isRegenerating,
}: ContentPanelProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? "")

  useEffect(() => {
    setDraft(value ?? "")
    setEditing(false)
  }, [value])

  function handleSave() {
    onSave(draft)
    setEditing(false)
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">{label}</span>
        <div className="flex items-center gap-2">
          {onRegenerate && (
            <button
              onClick={onRegenerate}
              disabled={isRegenerating}
              className="text-xs text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
            >
              {isRegenerating ? "Regenerating…" : "Regenerate"}
            </button>
          )}
          {!editing && value && (
            <button
              onClick={() => setEditing(true)}
              className="text-xs text-gray-500 hover:text-gray-700"
            >
              Edit
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
          />
          <div className="flex items-center justify-between">
            <CharCounter text={draft} limit={limit} />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setDraft(value ?? "")
                  setEditing(false)
                }}
                className="px-3 py-1 text-xs text-gray-600 hover:text-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={draft.length > limit}
                className="px-3 py-1 bg-indigo-600 text-white text-xs rounded-md hover:bg-indigo-700 disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          {value ? (
            <>
              <p className="text-sm text-gray-800 whitespace-pre-wrap">{value}</p>
              <div className="flex justify-end">
                <CharCounter text={value} limit={limit} />
              </div>
            </>
          ) : (
            <p className="text-sm text-gray-400 italic">Not generated yet.</p>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Hashtags panel
// ---------------------------------------------------------------------------

function HashtagsPanel({ hashtags }: { hashtags: string[] }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2">
      <span className="text-sm font-medium text-gray-700">Hashtags</span>
      {hashtags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {hashtags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700"
            >
              {tag.startsWith("#") ? tag : `#${tag}`}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-400 italic">Not generated yet.</p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// SSE hook for content generation
// ---------------------------------------------------------------------------

function useSseContentUpdates(businessId: string, pendingJobId: string | null) {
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

    es.addEventListener("content_complete", () => {
      queryClient.invalidateQueries({ queryKey: ["content-drafts", businessId] })
      es.close()
    })

    return () => {
      es.close()
    }
  }, [pendingJobId, businessId, queryClient])
}

// ---------------------------------------------------------------------------
// Draft card (expanded view of a completed draft)
// ---------------------------------------------------------------------------

function DraftCard({
  draft,
  businessId,
  onRegenerate,
}: {
  draft: ContentDraft
  businessId: string
  onRegenerate: (draftId: string, prompt: string) => void
}) {
  const updateDraft = useUpdateDraft(businessId)
  const deleteDraft = useDeleteDraft(businessId)
  const [expanded, setExpanded] = useState(false)

  function handleFieldSave(
    field: "gbpPost" | "facebookPost" | "instagramCaption" | "cta",
    value: string
  ) {
    updateDraft.mutate({ draftId: draft.id, fields: { [field]: value } })
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      <div
        className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-gray-50"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-3">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              draft.status === "COMPLETED"
                ? "bg-green-500"
                : draft.status === "PENDING"
                  ? "bg-amber-400 animate-pulse"
                  : "bg-red-500"
            }`}
          />
          <span className="text-sm font-medium text-gray-800 truncate max-w-xs">
            {draft.prompt}
          </span>
          <span className="text-xs text-gray-400">
            {new Date(draft.createdAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={(e) => {
              e.stopPropagation()
              onRegenerate(draft.id, draft.prompt)
            }}
            className="text-xs text-indigo-600 hover:text-indigo-800"
          >
            Regenerate
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              deleteDraft.mutate({ draftId: draft.id })
            }}
            className="text-xs text-red-500 hover:text-red-700"
          >
            Delete
          </button>
          <span className="text-gray-400 text-xs">{expanded ? "▲" : "▼"}</span>
        </div>
      </div>

      {expanded && draft.status === "COMPLETED" && (
        <div className="px-4 pb-4 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-gray-100 pt-4">
          <ContentPanel
            label="GBP Post"
            value={draft.gbpPost}
            limit={CONTENT_CHAR_LIMITS.gbpPost}
            draftId={draft.id}
            field="gbpPost"
            onSave={(v) => handleFieldSave("gbpPost", v)}
          />
          <ContentPanel
            label="Facebook Post"
            value={draft.facebookPost}
            limit={CONTENT_CHAR_LIMITS.facebookPost}
            draftId={draft.id}
            field="facebookPost"
            onSave={(v) => handleFieldSave("facebookPost", v)}
          />
          <ContentPanel
            label="Instagram Caption"
            value={draft.instagramCaption}
            limit={CONTENT_CHAR_LIMITS.instagramCaption}
            draftId={draft.id}
            field="instagramCaption"
            onSave={(v) => handleFieldSave("instagramCaption", v)}
          />
          <ContentPanel
            label="CTA"
            value={draft.cta}
            limit={CONTENT_CHAR_LIMITS.cta}
            draftId={draft.id}
            field="cta"
            onSave={(v) => handleFieldSave("cta", v)}
          />
          <div className="md:col-span-2">
            <HashtagsPanel hashtags={draft.hashtags} />
          </div>
        </div>
      )}

      {expanded && draft.status === "PENDING" && (
        <div className="px-4 pb-4 pt-3 border-t border-gray-100 text-sm text-amber-700 flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
          Content is being generated — this will update automatically.
        </div>
      )}

      {expanded && draft.status === "FAILED" && (
        <div className="px-4 pb-4 pt-3 border-t border-gray-100 text-sm text-red-700">
          Generation failed. Try regenerating.
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ContentStudioPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const { data: drafts, isLoading, error } = useContentDrafts(businessId)
  const generate = useGenerateContent(businessId)
  const regenerate = useRegenerateContent(businessId)

  const [prompt, setPrompt] = useState("")
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [pendingJobId, setPendingJobId] = useState<string | null>(null)

  useSseContentUpdates(businessId, pendingJobId)

  useEffect(() => {
    if (!pendingJobId || !drafts) return
    const job = drafts.find((d) => d.id === pendingJobId)
    if (job && (job.status === "COMPLETED" || job.status === "FAILED")) {
      setPendingJobId(null)
    }
  }, [drafts, pendingJobId])

  function handleGenerate() {
    setGenerateError(null)
    generate.mutate(
      { prompt },
      {
        onSuccess: ({ jobId }) => {
          setPendingJobId(jobId)
          setPrompt("")
        },
        onError: (err) => setGenerateError(err.message),
      }
    )
  }

  function handleRegenerate(previousJobId: string, originalPrompt: string) {
    setGenerateError(null)
    regenerate.mutate(
      { prompt: originalPrompt, previousJobId },
      {
        onSuccess: ({ jobId }) => setPendingJobId(jobId),
        onError: (err) => setGenerateError(err.message),
      }
    )
  }

  const monthlyUsed = drafts?.filter((d) => {
    const cycleStart = new Date()
    cycleStart.setDate(1)
    cycleStart.setHours(0, 0, 0, 0)
    return d.status === "COMPLETED" && new Date(d.createdAt) >= cycleStart
  }).length ?? 0

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <Link
            href="/dashboard/businesses"
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            ← Businesses
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">AI Content Studio</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Generate platform-ready content from a single prompt — GBP, Facebook, Instagram, hashtags, and CTA.
          </p>
        </div>
        <div className="w-64">
          <CreditMeter used={monthlyUsed} limit={10} />
        </div>
      </div>

      {/* Prompt input */}
      <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
        <label className="block text-sm font-medium text-gray-700">
          Describe what you want to promote
        </label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. Summer sale — 20% off all plumbing services this weekend only"
          rows={3}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-400">Min 3 characters</span>
          <button
            onClick={handleGenerate}
            disabled={
              generate.isPending ||
              regenerate.isPending ||
              Boolean(pendingJobId) ||
              prompt.trim().length < 3
            }
            className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {generate.isPending || Boolean(pendingJobId) ? "Generating…" : "Generate Content"}
          </button>
        </div>
      </div>

      {/* Errors */}
      {generateError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {generateError}
        </div>
      )}

      {/* Pending banner */}
      {pendingJobId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          Content is being generated — this page updates automatically when ready.
        </div>
      )}

      {/* Draft list */}
      {isLoading && (
        <div className="space-y-2">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="h-14 bg-gray-100 rounded-xl animate-pulse" />
          ))}
        </div>
      )}

      {error && !isLoading && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Failed to load drafts: {error.message}
        </div>
      )}

      {drafts && drafts.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-700">Content Drafts</h2>
          {drafts.map((draft) => (
            <DraftCard
              key={draft.id}
              draft={draft}
              businessId={businessId}
              onRegenerate={handleRegenerate}
            />
          ))}
        </div>
      )}

      {drafts && drafts.length === 0 && !isLoading && (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-16 flex flex-col items-center gap-3">
          <p className="text-gray-400 text-sm">No drafts yet.</p>
          <p className="text-gray-400 text-xs">Enter a prompt above and click Generate Content.</p>
        </div>
      )}
    </div>
  )
}
