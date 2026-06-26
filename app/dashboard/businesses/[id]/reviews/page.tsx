"use client"

import { useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  useReviews,
  useSubmitReply,
  useRequestAiReply,
  useToggleAutoReply,
  type Review,
  type ReviewFilters,
} from "@/lib/hooks/use-reviews"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function StarRating({ rating }: { rating: number }) {
  return (
    <span className="flex gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={n <= rating ? "text-amber-400" : "text-gray-200"}
          aria-hidden
        >
          ★
        </span>
      ))}
    </span>
  )
}

function replyStatusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "REPLIED": return "default"
    case "UNREPLIED": return "outline"
    case "AUTO_REPLY_FAILED": return "destructive"
    default: return "outline"
  }
}

function replyStatusLabel(status: string) {
  switch (status) {
    case "REPLIED": return "Replied"
    case "UNREPLIED": return "No reply"
    case "AUTO_REPLY_FAILED": return "Auto-reply failed"
    default: return status
  }
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

// ---------------------------------------------------------------------------
// Reply Drawer
// ---------------------------------------------------------------------------

interface ReplyDrawerProps {
  review: Review
  businessId: string
  onClose: () => void
}

function ReplyDrawer({ review, businessId, onClose }: ReplyDrawerProps) {
  const MAX_CHARS = 4096
  const [text, setText] = useState(review.replyText ?? "")
  const [error, setError] = useState<string | null>(null)

  const submitReply = useSubmitReply(businessId)
  const requestAi = useRequestAiReply(businessId)

  function handleSubmit() {
    setError(null)
    submitReply.mutate(
      { reviewId: review.id, replyText: text },
      {
        onSuccess: () => onClose(),
        onError: (err) => setError(err.message),
      }
    )
  }

  function handleAiReply() {
    setError(null)
    requestAi.mutate(
      { reviewId: review.id },
      {
        onSuccess: () => {
          setError(null)
          onClose()
        },
        onError: (err) => setError(err.message),
      }
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        aria-hidden
      />

      {/* Drawer panel */}
      <div className="relative z-10 w-full max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-semibold text-gray-900">
              {review.reviewerName ?? "Anonymous"}
            </p>
            <StarRating rating={review.starRating} />
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {review.reviewText && (
          <p className="text-sm text-gray-600 border-l-2 border-gray-200 pl-3">
            {review.reviewText}
          </p>
        )}

        {/* Text area */}
        <div className="space-y-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={MAX_CHARS}
            placeholder="Write your reply…"
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          />
          <div className="flex justify-between text-xs text-gray-400">
            <span />
            <span className={text.length > MAX_CHARS ? "text-red-500" : ""}>
              {text.length} / {MAX_CHARS}
            </span>
          </div>
        </div>

        {error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between gap-3">
          <button
            onClick={handleAiReply}
            disabled={requestAi.isPending}
            className="flex-1 px-3 py-2 border border-indigo-300 text-indigo-700 text-sm font-medium rounded-lg hover:bg-indigo-50 disabled:opacity-50 transition-colors"
          >
            {requestAi.isPending ? "Requesting…" : "Generate AI Reply"}
          </button>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-3 py-2 text-sm text-gray-600 hover:text-gray-800"
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={submitReply.isPending || !text.trim() || text.length > MAX_CHARS}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
            >
              {submitReply.isPending ? "Posting…" : "Post Reply"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Review row
// ---------------------------------------------------------------------------

function ReviewRow({
  review,
  businessId,
  onReply,
}: {
  review: Review
  businessId: string
  onReply: (r: Review) => void
}) {
  return (
    <div className="border-b border-gray-100 last:border-0 px-4 py-4 hover:bg-gray-50 transition-colors">
      <div className="flex items-start gap-4">
        {/* Avatar placeholder */}
        <div className="h-9 w-9 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 text-sm font-medium shrink-0">
          {review.reviewerName?.[0]?.toUpperCase() ?? "?"}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium text-sm text-gray-900">
                {review.reviewerName ?? "Anonymous"}
              </span>
              <StarRating rating={review.starRating} />
              <Badge variant={replyStatusVariant(review.replyStatus)}>
                {replyStatusLabel(review.replyStatus)}
              </Badge>
            </div>
            <span className="text-xs text-gray-400 shrink-0">
              {formatDate(review.reviewDate)}
            </span>
          </div>

          {review.reviewText && (
            <p className="mt-1 text-sm text-gray-600 line-clamp-3">{review.reviewText}</p>
          )}

          {review.replyText && (
            <div className="mt-2 ml-2 border-l-2 border-indigo-200 pl-3">
              <p className="text-xs text-indigo-600 font-medium mb-0.5">Your reply</p>
              <p className="text-sm text-gray-600 line-clamp-2">{review.replyText}</p>
            </div>
          )}
        </div>

        {/* Reply button */}
        <button
          onClick={() => onReply(review)}
          className="shrink-0 px-3 py-1.5 border border-gray-200 text-gray-600 text-xs font-medium rounded-lg hover:border-indigo-300 hover:text-indigo-700 transition-colors"
        >
          {review.replyText ? "Edit reply" : "Reply"}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Filter bar
// ---------------------------------------------------------------------------

const STAR_OPTIONS = [null, 1, 2, 3, 4, 5]
const STATUS_OPTIONS: Array<{
  value: ReviewFilters["replyStatus"]
  label: string
}> = [
  { value: null, label: "All" },
  { value: "UNREPLIED", label: "No reply" },
  { value: "REPLIED", label: "Replied" },
  { value: "AUTO_REPLY_FAILED", label: "Failed" },
]

interface FilterBarProps {
  filters: ReviewFilters
  onChange: (f: ReviewFilters) => void
  autoReply: boolean
  onToggleAutoReply: (v: boolean) => void
  togglePending: boolean
  toggleError: string | null
}

function FilterBar({
  filters,
  onChange,
  autoReply,
  onToggleAutoReply,
  togglePending,
  toggleError,
}: FilterBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Star filter */}
      <div className="flex gap-1">
        {STAR_OPTIONS.map((s) => (
          <button
            key={s ?? "all"}
            onClick={() => onChange({ ...filters, starRating: s, page: 1 })}
            className={`px-2.5 py-1 rounded-lg text-sm transition-colors ${
              filters.starRating === s
                ? "bg-indigo-600 text-white"
                : "border border-gray-200 text-gray-600 hover:border-indigo-300"
            }`}
          >
            {s === null ? "All" : `${s}★`}
          </button>
        ))}
      </div>

      {/* Reply status tabs */}
      <div className="flex gap-1">
        {STATUS_OPTIONS.map((opt) => (
          <button
            key={opt.value ?? "all"}
            onClick={() => onChange({ ...filters, replyStatus: opt.value, page: 1 })}
            className={`px-2.5 py-1 rounded-lg text-sm transition-colors ${
              filters.replyStatus === opt.value
                ? "bg-indigo-600 text-white"
                : "border border-gray-200 text-gray-600 hover:border-indigo-300"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Date range */}
      <input
        type="date"
        value={filters.dateFrom ?? ""}
        onChange={(e) =>
          onChange({ ...filters, dateFrom: e.target.value || null, page: 1 })
        }
        className="border border-gray-200 rounded-lg px-2 py-1 text-sm text-gray-600"
        aria-label="From date"
      />
      <span className="text-gray-400 text-sm">–</span>
      <input
        type="date"
        value={filters.dateTo ?? ""}
        onChange={(e) =>
          onChange({ ...filters, dateTo: e.target.value || null, page: 1 })
        }
        className="border border-gray-200 rounded-lg px-2 py-1 text-sm text-gray-600"
        aria-label="To date"
      />

      {/* Auto-reply toggle */}
      <div className="ml-auto flex items-center gap-2">
        {toggleError && (
          <span className="text-xs text-red-500">{toggleError}</span>
        )}
        <span className="text-sm text-gray-600">Auto-reply</span>
        <button
          role="switch"
          aria-checked={autoReply}
          onClick={() => onToggleAutoReply(!autoReply)}
          disabled={togglePending}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 ${
            autoReply ? "bg-indigo-600" : "bg-gray-200"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
              autoReply ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ReviewsPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const [filters, setFilters] = useState<ReviewFilters>({ page: 1, pageSize: 20 })
  const [activeReview, setActiveReview] = useState<Review | null>(null)
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false)
  const [toggleError, setToggleError] = useState<string | null>(null)

  const { data, isLoading, error } = useReviews(businessId, filters)
  const toggleAutoReply = useToggleAutoReply(businessId)

  const reviews = data?.data ?? []
  const meta = data?.meta

  function handleToggleAutoReply(enabled: boolean) {
    setToggleError(null)
    toggleAutoReply.mutate(
      { enabled },
      {
        onSuccess: ({ autoReplyEnabled: v }) => setAutoReplyEnabled(v),
        onError: (err) => setToggleError(err.message),
      }
    )
  }

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <Link
            href="/dashboard/businesses"
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            ← Businesses
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Review Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Reply to customer reviews manually or with AI-generated responses.
          </p>
        </div>
        {meta && (
          <span className="text-sm text-gray-400 mt-6">
            {meta.total} review{meta.total !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* Filters + auto-reply toggle */}
      <FilterBar
        filters={filters}
        onChange={setFilters}
        autoReply={autoReplyEnabled}
        onToggleAutoReply={handleToggleAutoReply}
        togglePending={toggleAutoReply.isPending}
        toggleError={toggleError}
      />

      {/* Loading skeletons */}
      {isLoading && (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-20 bg-gray-100 rounded-xl animate-pulse" />
          ))}
        </div>
      )}

      {/* Fetch error */}
      {error && !isLoading && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Failed to load reviews: {error.message}
        </div>
      )}

      {/* Review list */}
      {!isLoading && reviews.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          {reviews.map((review) => (
            <ReviewRow
              key={review.id}
              review={review}
              businessId={businessId}
              onReply={setActiveReview}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) - 1 }))}
            disabled={(filters.page ?? 1) <= 1}
            className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:border-indigo-300 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← Previous
          </button>
          <span className="text-sm text-gray-500">
            Page {meta.page} of {meta.totalPages}
          </span>
          <button
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}
            disabled={(filters.page ?? 1) >= meta.totalPages}
            className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:border-indigo-300 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !error && reviews.length === 0 && (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-16 flex flex-col items-center gap-3">
          <p className="text-gray-400 text-sm">No reviews match your filters.</p>
          {(filters.starRating || filters.replyStatus || filters.dateFrom || filters.dateTo) && (
            <button
              onClick={() => setFilters({ page: 1, pageSize: 20 })}
              className="text-sm text-indigo-600 hover:text-indigo-800"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Reply drawer */}
      {activeReview && (
        <ReplyDrawer
          review={activeReview}
          businessId={businessId}
          onClose={() => setActiveReview(null)}
        />
      )}
    </div>
  )
}
