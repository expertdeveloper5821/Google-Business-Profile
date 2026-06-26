"use client"

import { useState, useMemo } from "react"
import { useParams } from "next/navigation"
import { useSession } from "next-auth/react"
import Link from "next/link"
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts"
import {
  useAnalytics,
  useAgencyAnalytics,
  type PlatformStats,
  type BusinessSummary,
} from "@/lib/hooks/use-analytics"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

function toDateString(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function defaultRange(days: number): { from: string; to: string } {
  const to = new Date()
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000)
  return { from: toDateString(from), to: toDateString(to) }
}

function diffDays(from: string, to: string): number {
  return Math.round(
    (new Date(to).getTime() - new Date(from).getTime()) / (1000 * 60 * 60 * 24)
  )
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

function fmtWeek(week: string) {
  return new Date(week).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

// ---------------------------------------------------------------------------
// Preset range buttons
// ---------------------------------------------------------------------------

const PRESETS = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  { label: "365d", days: 365 },
]

interface DateRangePickerProps {
  from: string
  to: string
  onChange: (from: string, to: string) => void
  error: string | null
}

function DateRangePicker({ from, to, onChange, error }: DateRangePickerProps) {
  function handlePreset(days: number) {
    const r = defaultRange(days)
    onChange(r.from, r.to)
  }

  function handleFrom(e: React.ChangeEvent<HTMLInputElement>) {
    onChange(e.target.value, to)
  }

  function handleTo(e: React.ChangeEvent<HTMLInputElement>) {
    onChange(from, e.target.value)
  }

  const current = diffDays(from, to)

  return (
    <div className="flex flex-wrap items-center gap-3">
      {PRESETS.map((p) => (
        <button
          key={p.label}
          onClick={() => handlePreset(p.days)}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            current === p.days
              ? "bg-indigo-600 text-white"
              : "border border-gray-200 text-gray-600 hover:border-indigo-300"
          }`}
        >
          {p.label}
        </button>
      ))}
      <span className="text-gray-300">|</span>
      <input
        type="date"
        value={from}
        onChange={handleFrom}
        className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700"
        aria-label="From date"
      />
      <span className="text-gray-400 text-sm">–</span>
      <input
        type="date"
        value={to}
        onChange={handleTo}
        className="border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700"
        aria-label="To date"
      />
      {error && <span className="text-xs text-red-500">{error}</span>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Export buttons
// ---------------------------------------------------------------------------

function ExportButtons({ businessId, from, to }: { businessId: string; from: string; to: string }) {
  function exportUrl(format: "csv" | "pdf") {
    return `/api/businesses/${businessId}/analytics/export?format=${format}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
  }

  return (
    <div className="flex gap-2">
      <a
        href={exportUrl("csv")}
        download
        className="px-3 py-1.5 border border-gray-200 text-gray-600 text-sm font-medium rounded-lg hover:border-indigo-300 hover:text-indigo-700 transition-colors"
      >
        Export CSV
      </a>
      <a
        href={exportUrl("pdf")}
        download
        className="px-3 py-1.5 border border-gray-200 text-gray-600 text-sm font-medium rounded-lg hover:border-indigo-300 hover:text-indigo-700 transition-colors"
      >
        Export PDF
      </a>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Stat card
// ---------------------------------------------------------------------------

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Health score trend chart
// ---------------------------------------------------------------------------

function HealthScoreTrend({ data }: { data: Array<{ date: string; score: number }> }) {
  if (data.length < 2) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-gray-400">
        Not enough data. Health scores will appear here after several GBP syncs.
      </div>
    )
  }

  const chartData = data.map((d) => ({ date: fmtDate(d.date), score: d.score }))

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
        <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <Tooltip
          contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
          formatter={(v) => [`${v}`, "Health Score"]}
        />
        <Line
          type="monotone"
          dataKey="score"
          stroke="#6366f1"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

// ---------------------------------------------------------------------------
// Review growth bar chart
// ---------------------------------------------------------------------------

function ReviewGrowthChart({ data }: { data: Array<{ week: string; count: number }> }) {
  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-gray-400">
        No review data for this period.
      </div>
    )
  }

  const chartData = data.map((d) => ({ week: fmtWeek(d.week), count: d.count }))

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
        <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }} />
        <Bar dataKey="count" name="Reviews" fill="#6366f1" radius={[4, 4, 0, 0]} maxBarSize={40} />
      </BarChart>
    </ResponsiveContainer>
  )
}

// ---------------------------------------------------------------------------
// Posting frequency chart
// ---------------------------------------------------------------------------

function PostingFrequencyChart({ data }: { data: Array<{ week: string; count: number }> }) {
  if (data.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-gray-400">
        No published posts in this period.
      </div>
    )
  }

  const chartData = data.map((d) => ({ week: fmtWeek(d.week), count: d.count }))

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
        <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9ca3af" }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }} />
        <Bar dataKey="count" name="Publications" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
      </BarChart>
    </ResponsiveContainer>
  )
}

// ---------------------------------------------------------------------------
// Platform engagement cards
// ---------------------------------------------------------------------------

const PLATFORM_COLORS: Record<string, string> = {
  GBP: "#4285f4",
  FACEBOOK: "#1877f2",
  INSTAGRAM: "#e1306c",
}

function PlatformCard({ platform, stats }: { platform: string; stats: PlatformStats }) {
  const color = PLATFORM_COLORS[platform] ?? "#6366f1"

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center gap-2 mb-3">
        <span
          className="inline-block w-2.5 h-2.5 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="text-sm font-semibold text-gray-800">{platform}</span>
        <Badge variant="outline" className="ml-auto text-xs">
          {stats.count} post{stats.count !== 1 ? "s" : ""}
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs text-gray-500">
        <span>Likes</span>
        <span className="text-right font-medium text-gray-800">{stats.likes.toLocaleString()}</span>
        <span>Comments</span>
        <span className="text-right font-medium text-gray-800">{stats.comments.toLocaleString()}</span>
        <span>Shares</span>
        <span className="text-right font-medium text-gray-800">{stats.shares.toLocaleString()}</span>
        <span>Reach</span>
        <span className="text-right font-medium text-gray-800">{stats.reach.toLocaleString()}</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Audit history timeline
// ---------------------------------------------------------------------------

function AuditTimeline({ audits }: { audits: Array<{ id: string; createdAt: string; scores: Record<string, number | null>; actionItemCount: number }> }) {
  if (audits.length === 0) {
    return (
      <div className="py-8 flex items-center justify-center text-sm text-gray-400">
        No completed AI audits in this period.
      </div>
    )
  }

  const scoreKeys: Array<[string, string]> = [
    ["profileQuality", "Profile"],
    ["seoStrength", "SEO"],
    ["reputation", "Reputation"],
    ["activityLevel", "Activity"],
    ["competitorPosition", "Competitor"],
  ]

  return (
    <div className="space-y-3">
      {audits.map((a) => (
        <div key={a.id} className="rounded-xl border border-gray-100 bg-white p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-800">
              {new Date(a.createdAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            {a.actionItemCount > 0 && (
              <Badge variant="secondary" className="text-xs">
                {a.actionItemCount} action item{a.actionItemCount !== 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {scoreKeys.map(([key, label]) => {
              const val = a.scores[key]
              return (
                <div key={key} className="flex flex-col items-center bg-gray-50 rounded-lg px-3 py-1.5">
                  <span className="text-xs text-gray-400">{label}</span>
                  <span className="text-sm font-semibold text-gray-800">
                    {val !== null ? val : "—"}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Agency aggregate view
// ---------------------------------------------------------------------------

function AgencyView({ from, to }: { from: string; to: string }) {
  const { data, isLoading, error } = useAgencyAnalytics(from, to)

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Failed to load agency analytics: {error.message}
      </div>
    )
  }

  if (!data || data.businesses.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 py-12 flex items-center justify-center text-sm text-gray-400">
        No businesses found.
      </div>
    )
  }

  const agg = data.aggregate

  return (
    <div className="space-y-6">
      {/* Aggregate stats */}
      {agg && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <StatCard label="Businesses" value={String(agg.businessCount)} />
          <StatCard label="Avg Health Score" value={String(agg.avgHealthScore)} />
          <StatCard
            label="Total Reviews"
            value={String(agg.totalReviews)}
            sub={`Avg ${agg.avgRating} / 5`}
          />
          <StatCard label="Total Publications" value={String(agg.totalPublications)} />
        </div>
      )}

      {/* Per-business table */}
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">Business Overview</h3>
        </div>
        <div className="divide-y divide-gray-50">
          {data.businesses.map((b: BusinessSummary) => (
            <div key={b.id} className="px-4 py-3 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{b.name ?? "Unnamed"}</p>
              </div>
              <div className="flex items-center gap-6 text-xs text-gray-500 shrink-0">
                <span>
                  <span className="font-medium text-gray-800">
                    {b.healthScore ?? "—"}
                  </span>{" "}
                  health
                </span>
                <span>
                  <span className="font-medium text-gray-800">{b.reviewCount}</span>{" "}
                  reviews
                </span>
                <span>
                  <span className="font-medium text-gray-800">{b.avgRating ?? "—"}</span>{" "}
                  avg
                </span>
                <span>
                  <span className="font-medium text-gray-800">{b.totalPublications}</span>{" "}
                  posts
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Loading skeleton
// ---------------------------------------------------------------------------

function Skeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-24 bg-gray-100 rounded-xl animate-pulse" />
        ))}
      </div>
      <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
      <div className="h-64 bg-gray-100 rounded-xl animate-pulse" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function AnalyticsPage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id
  const { data: session } = useSession()
  const role = session?.user?.role as string | undefined

  const isAgencyOrAdmin = role === "AGENCY" || role === "ADMIN"

  const [activeTab, setActiveTab] = useState<"business" | "agency">("business")
  const [dateRange, setDateRange] = useState(() => defaultRange(30))
  const [dateError, setDateError] = useState<string | null>(null)

  function handleDateChange(from: string, to: string) {
    const days = diffDays(from, to)
    if (days < 7) {
      setDateError("Minimum range is 7 days.")
    } else if (days > 365) {
      setDateError("Maximum range is 365 days.")
    } else {
      setDateError(null)
      setDateRange({ from, to })
    }
  }

  const { data, isLoading, error } = useAnalytics(
    businessId,
    dateRange.from,
    dateRange.to
  )

  // Build engagement chart data merging platform stats
  const platformEntries = useMemo(
    () => Object.entries(data?.postingStats.byPlatform ?? {}),
    [data]
  )

  const hasEngagementData = platformEntries.length > 0

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-8">
      {/* Back link */}
      <div>
        <Link href="/dashboard/businesses" className="text-sm text-gray-500 hover:text-gray-700">
          ← Businesses
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Health score, reviews, content performance, and AI audit history.
          </p>
        </div>
        <ExportButtons businessId={businessId} from={dateRange.from} to={dateRange.to} />
      </div>

      {/* Tab switcher for agency / admin */}
      {isAgencyOrAdmin && (
        <div className="flex gap-1">
          {(["business", "agency"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors capitalize ${
                activeTab === tab
                  ? "bg-indigo-600 text-white"
                  : "border border-gray-200 text-gray-600 hover:border-indigo-300"
              }`}
            >
              {tab === "business" ? "This Business" : "Agency Overview"}
            </button>
          ))}
        </div>
      )}

      {/* Date range picker */}
      <DateRangePicker
        from={dateRange.from}
        to={dateRange.to}
        onChange={handleDateChange}
        error={dateError}
      />

      {/* Agency view */}
      {isAgencyOrAdmin && activeTab === "agency" ? (
        <AgencyView from={dateRange.from} to={dateRange.to} />
      ) : (
        <>
          {/* Loading */}
          {isLoading && <Skeleton />}

          {/* Error */}
          {error && !isLoading && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              Failed to load analytics: {error.message}
            </div>
          )}

          {data && (
            <div className="space-y-8">
              {/* Summary stat cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <StatCard
                  label="Health Score"
                  value={
                    data.healthScoreTrend.length > 0
                      ? String(
                          data.healthScoreTrend[data.healthScoreTrend.length - 1].score
                        )
                      : "—"
                  }
                  sub="Latest score"
                />
                <StatCard
                  label="Total Reviews"
                  value={String(data.reviewStats.total)}
                  sub={`${data.reviewStats.newThisWeek} new this week`}
                />
                <StatCard
                  label="Avg Rating"
                  value={
                    data.reviewStats.avgRating > 0
                      ? `${data.reviewStats.avgRating} / 5`
                      : "—"
                  }
                />
                <StatCard
                  label="Publications"
                  value={String(data.postingStats.totalPublications)}
                  sub={`${data.period.days}-day period`}
                />
              </div>

              {/* Health Score Trend */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  Health Score Trend
                </h2>
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <HealthScoreTrend data={data.healthScoreTrend} />
                </div>
              </section>

              {/* Review Growth */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  Review Growth
                </h2>
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <ReviewGrowthChart data={data.reviewStats.byWeek} />
                </div>
              </section>

              {/* Rating distribution */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  Rating Distribution
                </h2>
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  {data.reviewStats.total > 0 ? (
                    <div className="space-y-2">
                      {[5, 4, 3, 2, 1].map((star) => {
                        const count = data.reviewStats.byRating[star] ?? 0
                        const pct =
                          data.reviewStats.total > 0
                            ? Math.round((count / data.reviewStats.total) * 100)
                            : 0
                        return (
                          <div key={star} className="flex items-center gap-3 text-sm">
                            <span className="w-6 text-right text-gray-500">{star}★</span>
                            <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-amber-400 rounded-full transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-8 text-right text-gray-500 text-xs">
                              {pct}%
                            </span>
                            <span className="w-6 text-right text-gray-400 text-xs">
                              {count}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="h-24 flex items-center justify-center text-sm text-gray-400">
                      No reviews in this period.
                    </div>
                  )}
                </div>
              </section>

              {/* Posting Frequency */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  Posting Frequency
                </h2>
                <div className="rounded-xl border border-gray-200 bg-white p-4">
                  <PostingFrequencyChart data={data.postingStats.byWeek} />
                </div>
              </section>

              {/* Platform Engagement */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  Engagement by Platform
                </h2>
                {hasEngagementData ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {platformEntries.map(([platform, stats]) => (
                      <PlatformCard key={platform} platform={platform} stats={stats} />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-gray-300 bg-white py-10 flex items-center justify-center text-sm text-gray-400">
                    Data Unavailable — no published posts with engagement metrics yet.
                  </div>
                )}
              </section>

              {/* AI Recommendation History */}
              <section>
                <h2 className="text-base font-semibold text-gray-800 mb-3">
                  AI Audit History
                </h2>
                <AuditTimeline audits={data.auditHistory} />
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
