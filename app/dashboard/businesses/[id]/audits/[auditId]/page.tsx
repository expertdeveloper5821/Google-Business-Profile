"use client"

import { useParams } from "next/navigation"
import Link from "next/link"
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  Tooltip,
} from "recharts"
import { useAudit } from "@/lib/hooks/use-audits"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Types from n8n payload (stored as JSON in audit_reports)
// ---------------------------------------------------------------------------

interface Finding {
  dimension: string
  description: string
  severity: "high" | "medium" | "low"
}

interface ActionItem {
  priority: number
  action: string
  impact: string
  effort: "low" | "medium" | "high"
}

interface CompetitorRow {
  name: string
  overallScore?: number
  profileQuality?: number
  seoStrength?: number
  reputation?: number
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function scoreColor(score: number): string {
  if (score >= 70) return "#22c55e"
  if (score >= 40) return "#f59e0b"
  return "#ef4444"
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "COMPLETED") return "default"
  if (status === "PENDING" || status === "PROCESSING") return "secondary"
  if (status === "FAILED" || status === "TIMEOUT") return "destructive"
  return "outline"
}

function effortBadge(effort: string): "default" | "secondary" | "outline" {
  if (effort === "low") return "default"
  if (effort === "medium") return "secondary"
  return "outline"
}

function severityVariant(severity: string): "destructive" | "secondary" | "outline" {
  if (severity === "high") return "destructive"
  if (severity === "medium") return "secondary"
  return "outline"
}

// ---------------------------------------------------------------------------
// Radar chart — 5 audit dimensions
// ---------------------------------------------------------------------------

interface RadarData {
  dimension: string
  score: number
  fullMark: number
}

function AuditRadarChart({ data }: { data: RadarData[] }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <RadarChart data={data} margin={{ top: 8, right: 24, bottom: 8, left: 24 }}>
        <PolarGrid stroke="#e5e7eb" />
        <PolarAngleAxis
          dataKey="dimension"
          tick={{ fontSize: 12, fill: "#6b7280" }}
        />
        <PolarRadiusAxis
          angle={90}
          domain={[0, 100]}
          tick={{ fontSize: 10, fill: "#9ca3af" }}
          tickCount={5}
        />
        <Radar
          name="Score"
          dataKey="score"
          stroke="#6366f1"
          fill="#6366f1"
          fillOpacity={0.25}
          strokeWidth={2}
        />
        <Tooltip
          formatter={(value) => [`${value ?? 0} / 100`, "Score"]}
          contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
        />
      </RadarChart>
    </ResponsiveContainer>
  )
}

// ---------------------------------------------------------------------------
// Score pill for dimension cards
// ---------------------------------------------------------------------------

function DimensionCard({ label, score }: { label: string; score: number | null }) {
  if (score === null) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">{label}</p>
        <p className="text-sm text-gray-400 italic">Insufficient data</p>
      </div>
    )
  }
  const color = scoreColor(score)
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">{label}</p>
      <p className="text-2xl font-bold" style={{ color }}>
        {score}
        <span className="text-sm font-normal text-gray-400 ml-1">/ 100</span>
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AuditDetailPage() {
  const params = useParams<{ id: string; auditId: string }>()
  const { id: businessId, auditId } = params

  const { data: audit, isLoading, error } = useAudit(businessId, auditId)

  if (isLoading) {
    return (
      <div className="p-8 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-48 bg-gray-100 rounded animate-pulse" />
        <div className="h-72 bg-gray-100 rounded-xl animate-pulse" />
        <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
      </div>
    )
  }

  if (error || !audit) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <Link href={`/dashboard/businesses/${businessId}/audits`} className="text-sm text-gray-500 hover:text-gray-700">
          ← Audits
        </Link>
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {error?.message ?? "Audit report not found."}
        </div>
      </div>
    )
  }

  // Build radar data — use 0 for missing scores so the shape still renders
  const radarData: RadarData[] = [
    { dimension: "Profile Quality", score: audit.profileQualityScore ?? 0, fullMark: 100 },
    { dimension: "SEO Strength", score: audit.seoStrengthScore ?? 0, fullMark: 100 },
    { dimension: "Reputation", score: audit.reputationScore ?? 0, fullMark: 100 },
    { dimension: "Activity Level", score: audit.activityLevelScore ?? 0, fullMark: 100 },
    { dimension: "Competitor Pos.", score: audit.competitorPositionScore ?? 0, fullMark: 100 },
  ]

  const findings = (audit.findings as Finding[] | null) ?? []
  const actionItems = (audit.actionItems as ActionItem[] | null) ?? []
  const competitors = (audit.competitorData as CompetitorRow[] | null) ?? []

  const completedAt = audit.completedAt
    ? new Date(audit.completedAt).toLocaleString()
    : null

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8">
      {/* Back + header */}
      <div>
        <Link
          href={`/dashboard/businesses/${businessId}/audits`}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ← Audits
        </Link>
        <div className="flex items-center gap-3 mt-2">
          <h1 className="text-2xl font-bold text-gray-900">Audit Report</h1>
          <Badge variant={statusVariant(audit.status)}>{audit.status}</Badge>
        </div>
        {completedAt && (
          <p className="text-sm text-gray-400 mt-0.5">Completed {completedAt}</p>
        )}
      </div>

      {/* Summary */}
      {audit.summary && (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">
            Executive Summary
          </h2>
          <p className="text-sm text-gray-600 leading-relaxed">{audit.summary}</p>
        </div>
      )}

      {/* Radar chart */}
      <section>
        <h2 className="text-base font-semibold text-gray-800 mb-3">Dimension Scores</h2>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <AuditRadarChart data={radarData} />
        </div>
      </section>

      {/* Dimension cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <DimensionCard label="Profile Quality" score={audit.profileQualityScore} />
        <DimensionCard label="SEO Strength" score={audit.seoStrengthScore} />
        <DimensionCard label="Reputation" score={audit.reputationScore} />
        <DimensionCard label="Activity Level" score={audit.activityLevelScore} />
        <DimensionCard label="Competitor Position" score={audit.competitorPositionScore} />
      </div>

      {/* Findings */}
      {findings.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-gray-800 mb-3">Findings</h2>
          <div className="space-y-2">
            {findings.map((f, i) => (
              <div
                key={i}
                className="rounded-xl border border-gray-200 bg-white p-4 flex gap-3"
              >
                <Badge variant={severityVariant(f.severity)} className="shrink-0 self-start mt-0.5">
                  {f.severity}
                </Badge>
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-0.5">{f.dimension}</p>
                  <p className="text-sm text-gray-700">{f.description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Action items */}
      {actionItems.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-gray-800 mb-3">
            Prioritized Action Items
          </h2>
          <div className="space-y-2">
            {actionItems
              .sort((a, b) => a.priority - b.priority)
              .map((item, i) => (
                <div
                  key={i}
                  className="rounded-xl border border-gray-200 bg-white p-4 flex gap-3"
                >
                  <span className="text-2xl font-bold text-gray-200 leading-none shrink-0">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <Badge variant={effortBadge(item.effort)} className="text-xs">
                        {item.effort} effort
                      </Badge>
                    </div>
                    <p className="text-sm font-medium text-gray-800">{item.action}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{item.impact}</p>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Competitor comparison table */}
      {competitors.length > 0 && (
        <section>
          <h2 className="text-base font-semibold text-gray-800 mb-3">
            Competitor Comparison
          </h2>
          <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Competitor</th>
                  <th className="px-4 py-3 text-center font-medium text-gray-600">Overall</th>
                  <th className="px-4 py-3 text-center font-medium text-gray-600">Profile</th>
                  <th className="px-4 py-3 text-center font-medium text-gray-600">SEO</th>
                  <th className="px-4 py-3 text-center font-medium text-gray-600">Reputation</th>
                </tr>
              </thead>
              <tbody>
                {competitors.map((c, i) => (
                  <tr key={i} className="border-b border-gray-100 last:border-0">
                    <td className="px-4 py-3 font-medium text-gray-800">{c.name}</td>
                    <td className="px-4 py-3 text-center">
                      {c.overallScore !== undefined ? (
                        <span
                          className="font-semibold"
                          style={{ color: scoreColor(c.overallScore) }}
                        >
                          {c.overallScore}
                        </span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-gray-600">
                      {c.profileQuality ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-center text-gray-600">
                      {c.seoStrength ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-center text-gray-600">
                      {c.reputation ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Pending / in-progress state */}
      {(audit.status === "PENDING" || audit.status === "PROCESSING") && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          Audit is still processing. Results will appear here when complete.
        </div>
      )}
    </div>
  )
}
