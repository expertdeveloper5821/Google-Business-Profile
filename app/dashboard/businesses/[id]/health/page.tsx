"use client"

import { useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts"
import { useHealthScore, useHealthScoreHistory } from "@/lib/hooks/use-health-score"
import type { FactorBreakdown, Recommendation } from "@/lib/health-score/compute"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function scoreColor(score: number): string {
  if (score >= 70) return "#22c55e" // green-500
  if (score >= 40) return "#f59e0b" // amber-500
  return "#ef4444"                  // red-500
}

function scoreBand(score: number): { label: string; variant: "default" | "secondary" | "destructive" | "outline" } {
  if (score >= 70) return { label: "Good", variant: "default" }
  if (score >= 40) return { label: "Fair", variant: "secondary" }
  return { label: "Needs Work", variant: "destructive" }
}

// ---------------------------------------------------------------------------
// Circular gauge using SVG
// ---------------------------------------------------------------------------

function CircularGauge({ score }: { score: number }) {
  const radius = 80
  const stroke = 14
  const normalizedRadius = radius - stroke / 2
  const circumference = 2 * Math.PI * normalizedRadius
  const progress = Math.max(0, Math.min(score, 100)) / 100
  const dashOffset = circumference * (1 - progress)
  const color = scoreColor(score)
  const band = scoreBand(score)

  return (
    <div className="flex flex-col items-center gap-3">
      <svg width={radius * 2} height={radius * 2} className="-rotate-90">
        {/* Track */}
        <circle
          cx={radius}
          cy={radius}
          r={normalizedRadius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth={stroke}
        />
        {/* Progress */}
        <circle
          cx={radius}
          cy={radius}
          r={normalizedRadius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      {/* Score label overlaid in the center */}
      <div
        className="absolute flex flex-col items-center justify-center"
        style={{ width: radius * 2, height: radius * 2, marginTop: -(radius * 2 + 12) }}
      >
        <span className="text-4xl font-bold" style={{ color }}>
          {score}
        </span>
        <span className="text-xs text-gray-500 -mt-1">/ 100</span>
      </div>
      <Badge variant={band.variant}>{band.label}</Badge>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Factor breakdown accordion
// ---------------------------------------------------------------------------

function FactorRow({ factor }: { factor: FactorBreakdown }) {
  const [open, setOpen] = useState(false)
  const pct = Math.round((factor.score / factor.maxScore) * 100)
  const color = scoreColor(pct)

  return (
    <div className="border border-gray-100 rounded-lg overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-sm font-medium text-gray-800 truncate">{factor.label}</span>
          {factor.dataGap && (
            <span className="text-xs text-amber-600 bg-amber-50 rounded px-1.5 py-0.5 shrink-0">
              data gap
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-sm font-semibold" style={{ color }}>
            {factor.score}/{factor.maxScore}
          </span>
          <span className="text-gray-400 text-xs">{open ? "▲" : "▼"}</span>
        </div>
      </button>

      {/* Progress bar */}
      <div className="px-4 pb-2">
        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${pct}%`, backgroundColor: color }}
          />
        </div>
      </div>

      {open && (
        <div className="px-4 pb-3 text-xs text-gray-500 border-t border-gray-50 pt-2">
          <p>
            Weight: <span className="font-medium">{Math.round(factor.weight * 100)}%</span>{" "}
            · Deficit: <span className="font-medium">{factor.deficit} pts</span>{" "}
            · Impact score: <span className="font-medium">{(factor.weight * factor.deficit).toFixed(2)}</span>
          </p>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Recommendation card
// ---------------------------------------------------------------------------

function RecommendationCard({
  rec,
  rank,
}: {
  rec: Recommendation
  rank: number
}) {
  const priorityLabel =
    rec.priority >= 4 ? "High" : rec.priority >= 2 ? "Medium" : "Low"
  const priorityVariant: "destructive" | "secondary" | "outline" =
    rec.priority >= 4 ? "destructive" : rec.priority >= 2 ? "secondary" : "outline"

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 flex gap-3">
      <span className="text-2xl font-bold text-gray-200 leading-none shrink-0">
        {rank}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <Badge variant={priorityVariant} className="text-xs">
            {priorityLabel} impact
          </Badge>
          {rec.dataGap && (
            <Badge variant="outline" className="text-xs text-amber-600">
              data gap
            </Badge>
          )}
        </div>
        <p className="text-sm text-gray-700">{rec.action}</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 90-day trend chart
// ---------------------------------------------------------------------------

function TrendChart({
  data,
}: {
  data: Array<{ computedAt: string; score: number }>
}) {
  const chartData = [...data]
    .reverse()
    .map((d) => ({
      date: new Date(d.computedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      score: d.score,
    }))

  if (chartData.length < 2) {
    return (
      <div className="h-48 flex items-center justify-center text-sm text-gray-400">
        Not enough data for a trend chart yet. Check back after a few syncs.
      </div>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          domain={[0, 100]}
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          contentStyle={{
            borderRadius: 8,
            border: "1px solid #e5e7eb",
            fontSize: 12,
          }}
          formatter={(value) => [`${value ?? 0}`, "Health Score"]}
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
// Page
// ---------------------------------------------------------------------------

export default function HealthScorePage() {
  const params = useParams<{ id: string }>()
  const businessId = params.id

  const { data: healthScore, isLoading, error } = useHealthScore(businessId)
  const { data: history } = useHealthScoreHistory(businessId)

  return (
    <div className="p-8 max-w-3xl mx-auto space-y-8">
      {/* Back link */}
      <div>
        <Link
          href="/dashboard/businesses"
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ← Businesses
        </Link>
      </div>

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">GBP Health Score</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Computed from your profile completeness, reviews, photos, post activity, keywords, and local SEO signals.
        </p>
      </div>

      {/* Loading skeleton */}
      {isLoading && (
        <div className="space-y-4">
          <div className="h-48 bg-gray-100 rounded-xl animate-pulse" />
          <div className="h-32 bg-gray-100 rounded-xl animate-pulse" />
        </div>
      )}

      {/* Empty state — GBP connected but no sync yet */}
      {!isLoading && !error && healthScore === null && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No health score has been computed yet. Connect your GBP and trigger a sync to generate your first score.
        </div>
      )}

      {/* Real error */}
      {error && !isLoading && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Failed to load health score: {error.message}
        </div>
      )}

      {healthScore && (
        <>
          {/* Score card */}
          <div className="rounded-xl border border-gray-200 bg-white p-6">
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="relative">
                <CircularGauge score={healthScore.score} />
              </div>
              <div className="flex-1 space-y-1">
                <p className="text-xs text-gray-400 uppercase tracking-wide">
                  Overall Health Score
                </p>
                <p className="text-gray-600 text-sm">
                  Last computed{" "}
                  {new Date(healthScore.computedAt).toLocaleString()}
                </p>
                {healthScore.computedAt && (
                  <p className="text-xs text-gray-400">
                    Scores update automatically after each GBP sync.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Factor breakdown */}
          <section>
            <h2 className="text-base font-semibold text-gray-800 mb-3">
              Factor Breakdown
            </h2>
            <div className="space-y-2">
              {healthScore.factorBreakdown.map((factor) => (
                <FactorRow key={factor.factor} factor={factor} />
              ))}
            </div>
          </section>

          {/* Top recommendations */}
          <section>
            <h2 className="text-base font-semibold text-gray-800 mb-3">
              Top Recommendations
            </h2>
            <div className="space-y-3">
              {healthScore.recommendations.slice(0, 3).map((rec, i) => (
                <RecommendationCard key={rec.factor} rec={rec} rank={i + 1} />
              ))}
            </div>
          </section>

          {/* 90-day trend */}
          <section>
            <h2 className="text-base font-semibold text-gray-800 mb-3">
              90-Day Trend
            </h2>
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <TrendChart data={history ?? [healthScore]} />
            </div>
          </section>
        </>
      )}
    </div>
  )
}
