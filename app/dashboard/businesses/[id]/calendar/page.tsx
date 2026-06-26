"use client"

import { useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  usePosts,
  useCreatePost,
  useUpdatePost,
  useDeletePost,
  usePublishPost,
  type ScheduledPost,
} from "@/lib/hooks/use-posts"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PLATFORM_COLORS: Record<string, string> = {
  GBP: "bg-blue-100 text-blue-700",
  FACEBOOK: "bg-indigo-100 text-indigo-700",
  INSTAGRAM: "bg-pink-100 text-pink-700",
}

const STATUS_COLORS: Record<string, string> = {
  DRAFT: "bg-gray-100 text-gray-600",
  SCHEDULED: "bg-amber-100 text-amber-700",
  PUBLISHING: "bg-blue-100 text-blue-700",
  PUBLISHED: "bg-green-100 text-green-700",
  FAILED: "bg-red-100 text-red-700",
}

function formatRelative(dateStr: string): string {
  const ms = new Date(dateStr).getTime() - Date.now()
  if (ms < 0) return "past"
  const mins = Math.floor(ms / 60_000)
  if (mins < 60) return `in ${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `in ${hours}h`
  return `in ${Math.floor(hours / 24)}d`
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

function getFirstDayOfWeek(year: number, month: number): number {
  return new Date(year, month, 1).getDay()
}

// ---------------------------------------------------------------------------
// Platform badge
// ---------------------------------------------------------------------------

function PlatformBadge({ platform }: { platform: string }) {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium ${PLATFORM_COLORS[platform] ?? "bg-gray-100 text-gray-600"}`}
    >
      {platform}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] ?? "bg-gray-100 text-gray-600"}`}
    >
      {status === "PUBLISHING" && (
        <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
      )}
      {status}
    </span>
  )
}

// ---------------------------------------------------------------------------
// New Post Form
// ---------------------------------------------------------------------------

interface NewPostFormProps {
  businessId: string
  onClose: () => void
}

function NewPostForm({ businessId, onClose }: NewPostFormProps) {
  const create = useCreatePost(businessId)
  const [bodyText, setBodyText] = useState("")
  const [title, setTitle] = useState("")
  const [platforms, setPlatforms] = useState<string[]>(["GBP"])
  const [scheduledAt, setScheduledAt] = useState("")
  const [asDraft, setAsDraft] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function togglePlatform(p: string) {
    setPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    )
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    create.mutate(
      {
        title: title.trim() || undefined,
        bodyText,
        platforms,
        scheduledAt,
        status: asDraft ? "DRAFT" : "SCHEDULED",
      },
      {
        onSuccess: () => onClose(),
        onError: (err) => setError(err.message),
      }
    )
  }

  // Build min datetime string (now + 5 min)
  const minDate = new Date(Date.now() + 5 * 60 * 1000).toISOString().slice(0, 16)
  const maxDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Title (optional)</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Post title"
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Content</label>
        <textarea
          value={bodyText}
          onChange={(e) => setBodyText(e.target.value)}
          placeholder="Write your post content…"
          rows={4}
          required
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-2">Platforms</label>
        <div className="flex gap-2">
          {["GBP", "FACEBOOK", "INSTAGRAM"].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => togglePlatform(p)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                platforms.includes(p)
                  ? "bg-indigo-600 border-indigo-600 text-white"
                  : "bg-white border-gray-300 text-gray-600 hover:border-gray-400"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Schedule date & time</label>
        <input
          type="datetime-local"
          value={scheduledAt}
          onChange={(e) => setScheduledAt(e.target.value)}
          min={asDraft ? undefined : minDate}
          max={asDraft ? undefined : maxDate}
          required
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
        <input
          type="checkbox"
          checked={asDraft}
          onChange={(e) => setAsDraft(e.target.checked)}
          className="rounded"
        />
        Save as draft (skip lead-time validation)
      </label>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={create.isPending || platforms.length === 0 || !bodyText.trim()}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {create.isPending ? "Saving…" : asDraft ? "Save Draft" : "Schedule Post"}
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Monthly calendar grid
// ---------------------------------------------------------------------------

function CalendarGrid({
  year,
  month,
  posts,
}: {
  year: number
  month: number
  posts: ScheduledPost[]
}) {
  const daysInMonth = getDaysInMonth(year, month)
  const firstDay = getFirstDayOfWeek(year, month)

  const postsByDay: Record<number, ScheduledPost[]> = {}
  for (const post of posts) {
    const d = new Date(post.scheduledAt)
    if (d.getFullYear() === year && d.getMonth() === month) {
      const day = d.getDate()
      ;(postsByDay[day] = postsByDay[day] ?? []).push(post)
    }
  }

  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  const today = new Date()
  const isToday = (day: number) =>
    today.getFullYear() === year &&
    today.getMonth() === month &&
    today.getDate() === day

  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

  return (
    <div>
      <div className="grid grid-cols-7 mb-1">
        {DAYS.map((d) => (
          <div key={d} className="text-center text-xs font-medium text-gray-400 py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px bg-gray-200 rounded-xl overflow-hidden border border-gray-200">
        {cells.map((day, i) => (
          <div
            key={i}
            className={`bg-white min-h-[90px] p-1.5 ${day ? "" : "bg-gray-50"}`}
          >
            {day && (
              <>
                <span
                  className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-medium mb-1 ${
                    isToday(day)
                      ? "bg-indigo-600 text-white"
                      : "text-gray-600"
                  }`}
                >
                  {day}
                </span>
                <div className="space-y-0.5">
                  {(postsByDay[day] ?? []).slice(0, 3).map((post) => (
                    <div
                      key={post.id}
                      className="text-xs rounded px-1 py-0.5 truncate bg-indigo-50 text-indigo-700"
                      title={post.bodyText}
                    >
                      {post.title ?? post.bodyText.slice(0, 20)}
                    </div>
                  ))}
                  {(postsByDay[day]?.length ?? 0) > 3 && (
                    <span className="text-xs text-gray-400">
                      +{(postsByDay[day]?.length ?? 0) - 3} more
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Post row in the draft/scheduled list
// ---------------------------------------------------------------------------

function PostRow({
  post,
  businessId,
}: {
  post: ScheduledPost
  businessId: string
}) {
  const deletePost = useDeletePost(businessId)
  const publishPost = usePublishPost(businessId)
  const isPast = new Date(post.scheduledAt) <= new Date()

  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-colors">
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusBadge status={post.status} />
          {post.platforms.map((p) => (
            <PlatformBadge key={p} platform={p} />
          ))}
        </div>
        <p className="text-sm text-gray-800 truncate">
          {post.title ? (
            <>
              <span className="font-medium">{post.title}</span>
              {" — "}
            </>
          ) : null}
          {post.bodyText}
        </p>
        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span>{new Date(post.scheduledAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
          {!isPast && post.status === "SCHEDULED" && (
            <span className="text-amber-600 font-medium">({formatRelative(post.scheduledAt)})</span>
          )}
          {post.retryCount > 0 && (
            <span className="text-red-500">retry {post.retryCount}</span>
          )}
        </div>
        {post.lastError && (
          <p className="text-xs text-red-600 truncate">{post.lastError}</p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {(post.status === "DRAFT" || post.status === "SCHEDULED") && !isPast && (
          <button
            onClick={() => publishPost.mutate({ postId: post.id })}
            disabled={publishPost.isPending}
            className="text-xs text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
          >
            Publish now
          </button>
        )}
        {!isPast && (post.status === "DRAFT" || post.status === "SCHEDULED") && (
          <button
            onClick={() => deletePost.mutate({ postId: post.id })}
            disabled={deletePost.isPending}
            className="text-xs text-red-500 hover:text-red-700 disabled:opacity-40"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function CalendarPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const { data: posts, isLoading, error } = usePosts(businessId)

  const now = new Date()
  const [viewYear, setViewYear] = useState(now.getFullYear())
  const [viewMonth, setViewMonth] = useState(now.getMonth())
  const [showNewForm, setShowNewForm] = useState(false)
  const [activeTab, setActiveTab] = useState<"all" | "draft" | "scheduled" | "failed">("all")

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ]

  function prevMonth() {
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11) }
    else setViewMonth((m) => m - 1)
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0) }
    else setViewMonth((m) => m + 1)
  }

  const allPosts = posts ?? []

  const listPosts = allPosts.filter((p) => {
    if (activeTab === "draft") return p.status === "DRAFT"
    if (activeTab === "scheduled") return p.status === "SCHEDULED"
    if (activeTab === "failed") return p.status === "FAILED"
    return true
  })

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <Link href="/dashboard/businesses" className="text-sm text-gray-500 hover:text-gray-700">
            ← Businesses
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Content Calendar</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Schedule and manage posts across GBP, Facebook, and Instagram.
          </p>
        </div>
        <button
          onClick={() => setShowNewForm(true)}
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
        >
          + New Post
        </button>
      </div>

      {/* New post modal */}
      {showNewForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-gray-900">New Scheduled Post</h2>
              <button onClick={() => setShowNewForm(false)} className="text-gray-400 hover:text-gray-600">
                ✕
              </button>
            </div>
            <NewPostForm businessId={businessId} onClose={() => setShowNewForm(false)} />
          </div>
        </div>
      )}

      {/* Calendar navigation */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <button onClick={prevMonth} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600">
            ‹
          </button>
          <span className="text-base font-semibold text-gray-900">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          <button onClick={nextMonth} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600">
            ›
          </button>
        </div>

        {isLoading ? (
          <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
        ) : (
          <CalendarGrid year={viewYear} month={viewMonth} posts={allPosts} />
        )}
      </div>

      {/* Post list */}
      <div className="space-y-3">
        <div className="flex items-center gap-1">
          {(["all", "scheduled", "draft", "failed"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeTab === tab
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Failed to load posts: {error.message}
          </div>
        )}

        {isLoading && (
          <div className="space-y-2">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
            ))}
          </div>
        )}

        {!isLoading && listPosts.length === 0 && (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white py-12 flex flex-col items-center gap-2">
            <p className="text-sm text-gray-400">No posts to show.</p>
            <button
              onClick={() => setShowNewForm(true)}
              className="text-sm text-indigo-600 hover:text-indigo-800"
            >
              Create your first scheduled post
            </button>
          </div>
        )}

        {!isLoading && listPosts.length > 0 && (
          <div className="space-y-2">
            {listPosts.map((post) => (
              <PostRow key={post.id} post={post} businessId={businessId} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
