import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import React from "react"
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer"

type Ctx = { params: Promise<{ id: string }> }

const MIN_DAYS = 7
const MAX_DAYS = 365

function parseDate(value: string | null): Date | null {
  if (!value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

async function getAuthorizedBusiness(businessId: string, userId: string, role: string) {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
    select: { id: true, name: true, ownerId: true, agencyId: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
}

// ---------------------------------------------------------------------------
// PDF document component
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica" },
  title: { fontSize: 18, fontWeight: "bold", marginBottom: 4 },
  subtitle: { fontSize: 10, color: "#6b7280", marginBottom: 20 },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 12, fontWeight: "bold", marginBottom: 6, color: "#1f2937" },
  row: { flexDirection: "row", marginBottom: 3 },
  label: { width: 160, color: "#6b7280" },
  value: { flex: 1, color: "#111827" },
  divider: { borderBottom: "1 solid #e5e7eb", marginBottom: 12, marginTop: 4 },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f9fafb",
    padding: "4 6",
    marginBottom: 2,
    fontWeight: "bold",
  },
  tableRow: {
    flexDirection: "row",
    padding: "3 6",
    borderBottom: "1 solid #f3f4f6",
  },
  col1: { width: "40%" },
  col2: { width: "20%", textAlign: "right" },
  col3: { width: "20%", textAlign: "right" },
  col4: { width: "20%", textAlign: "right" },
})

interface AnalyticsData {
  businessName: string | null
  period: { from: string; to: string; days: number }
  healthScoreTrend: Array<{ date: string; score: number }>
  reviewStats: {
    total: number
    avgRating: number
    newThisWeek: number
    byRating: Record<number, number>
  }
  postingStats: {
    totalPublications: number
    byPlatform: Record<string, { count: number; likes: number; comments: number; shares: number; reach: number }>
  }
  auditHistory: Array<{
    id: string
    createdAt: string
    scores: {
      profileQuality: number | null
      seoStrength: number | null
      reputation: number | null
      activityLevel: number | null
      competitorPosition: number | null
    }
    actionItemCount: number
  }>
}

function AnalyticsPdf({ data }: { data: AnalyticsData }) {
  const fromDate = new Date(data.period.from).toLocaleDateString()
  const toDate = new Date(data.period.to).toLocaleDateString()

  const latestScore =
    data.healthScoreTrend.length > 0
      ? data.healthScoreTrend[data.healthScoreTrend.length - 1].score
      : null

  return React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "A4", style: styles.page },
      // Title
      React.createElement(Text, { style: styles.title }, "Analytics Report"),
      React.createElement(
        Text,
        { style: styles.subtitle },
        `${data.businessName ?? "Business"} · ${fromDate} – ${toDate} (${data.period.days} days)`
      ),
      React.createElement(View, { style: styles.divider }),

      // Health Score
      React.createElement(
        View,
        { style: styles.section },
        React.createElement(Text, { style: styles.sectionTitle }, "GBP Health Score"),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "Latest score"),
          React.createElement(
            Text,
            { style: styles.value },
            latestScore !== null ? String(latestScore) : "No data"
          )
        ),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "Data points (trend)"),
          React.createElement(
            Text,
            { style: styles.value },
            String(data.healthScoreTrend.length)
          )
        )
      ),
      React.createElement(View, { style: styles.divider }),

      // Reviews
      React.createElement(
        View,
        { style: styles.section },
        React.createElement(Text, { style: styles.sectionTitle }, "Review Summary"),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "Total reviews"),
          React.createElement(Text, { style: styles.value }, String(data.reviewStats.total))
        ),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "Average rating"),
          React.createElement(
            Text,
            { style: styles.value },
            data.reviewStats.avgRating > 0 ? `${data.reviewStats.avgRating} / 5` : "N/A"
          )
        ),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "New this week"),
          React.createElement(
            Text,
            { style: styles.value },
            String(data.reviewStats.newThisWeek)
          )
        )
      ),
      React.createElement(View, { style: styles.divider }),

      // Posting
      React.createElement(
        View,
        { style: styles.section },
        React.createElement(Text, { style: styles.sectionTitle }, "Content Publishing"),
        React.createElement(
          View,
          { style: styles.row },
          React.createElement(Text, { style: styles.label }, "Total publications"),
          React.createElement(
            Text,
            { style: styles.value },
            String(data.postingStats.totalPublications)
          )
        ),
        ...Object.entries(data.postingStats.byPlatform).map(([platform, stats]) =>
          React.createElement(
            View,
            { style: styles.row, key: platform },
            React.createElement(
              Text,
              { style: styles.label },
              platform
            ),
            React.createElement(
              Text,
              { style: styles.value },
              `${stats.count} posts · ${stats.likes} likes · ${stats.comments} comments · ${stats.reach} reach`
            )
          )
        )
      ),
      React.createElement(View, { style: styles.divider }),

      // Audit history
      data.auditHistory.length > 0
        ? React.createElement(
            View,
            { style: styles.section },
            React.createElement(Text, { style: styles.sectionTitle }, "AI Audit History"),
            React.createElement(
              View,
              { style: styles.tableHeader },
              React.createElement(Text, { style: styles.col1 }, "Date"),
              React.createElement(Text, { style: styles.col2 }, "Profile"),
              React.createElement(Text, { style: styles.col3 }, "SEO"),
              React.createElement(Text, { style: styles.col4 }, "Reputation")
            ),
            ...data.auditHistory.slice(0, 10).map((a) =>
              React.createElement(
                View,
                { style: styles.tableRow, key: a.id },
                React.createElement(
                  Text,
                  { style: styles.col1 },
                  new Date(a.createdAt).toLocaleDateString()
                ),
                React.createElement(
                  Text,
                  { style: styles.col2 },
                  a.scores.profileQuality !== null ? String(a.scores.profileQuality) : "—"
                ),
                React.createElement(
                  Text,
                  { style: styles.col3 },
                  a.scores.seoStrength !== null ? String(a.scores.seoStrength) : "—"
                ),
                React.createElement(
                  Text,
                  { style: styles.col4 },
                  a.scores.reputation !== null ? String(a.scores.reputation) : "—"
                )
              )
            )
          )
        : null
    )
  )
}

// ---------------------------------------------------------------------------
// CSV builder
// ---------------------------------------------------------------------------

function buildCsv(data: AnalyticsData): string {
  const lines: string[] = []

  lines.push("Analytics Report")
  lines.push(`Business,${data.businessName ?? ""}`)
  lines.push(`Period,${new Date(data.period.from).toLocaleDateString()} - ${new Date(data.period.to).toLocaleDateString()}`)
  lines.push(`Days,${data.period.days}`)
  lines.push("")

  lines.push("Health Score Trend")
  lines.push("Date,Score")
  data.healthScoreTrend.forEach((h) => {
    lines.push(`${new Date(h.date).toLocaleDateString()},${h.score}`)
  })
  lines.push("")

  lines.push("Review Stats")
  lines.push(`Total Reviews,${data.reviewStats.total}`)
  lines.push(`Average Rating,${data.reviewStats.avgRating}`)
  lines.push(`New This Week,${data.reviewStats.newThisWeek}`)
  lines.push("")
  lines.push("Rating Distribution")
  lines.push("Stars,Count")
  for (let i = 5; i >= 1; i--) {
    lines.push(`${i},${data.reviewStats.byRating[i] ?? 0}`)
  }
  lines.push("")

  lines.push("Content Publishing")
  lines.push(`Total Publications,${data.postingStats.totalPublications}`)
  lines.push("")
  lines.push("Platform,Posts,Likes,Comments,Shares,Reach")
  Object.entries(data.postingStats.byPlatform).forEach(([platform, s]) => {
    lines.push(`${platform},${s.count},${s.likes},${s.comments},${s.shares},${s.reach}`)
  })
  lines.push("")

  if (data.auditHistory.length > 0) {
    lines.push("AI Audit History")
    lines.push("Date,Profile Quality,SEO Strength,Reputation,Activity Level,Competitor Position,Action Items")
    data.auditHistory.forEach((a) => {
      const s = a.scores
      lines.push(
        [
          new Date(a.createdAt).toLocaleDateString(),
          s.profileQuality ?? "",
          s.seoStrength ?? "",
          s.reputation ?? "",
          s.activityLevel ?? "",
          s.competitorPosition ?? "",
          a.actionItemCount,
        ].join(",")
      )
    })
  }

  return lines.join("\n")
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export const GET = requirePermission<Ctx>("analytics:export")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const url = new URL(req.url)
  const format = url.searchParams.get("format") ?? "csv"
  const fromParam = url.searchParams.get("from")
  const toParam = url.searchParams.get("to")

  if (format !== "csv" && format !== "pdf") {
    return NextResponse.json({ error: "format must be csv or pdf" }, { status: 400 })
  }

  const now = new Date()
  const toDate = parseDate(toParam) ?? now
  const fromDate = parseDate(fromParam) ?? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < MIN_DAYS || diffDays > MAX_DAYS) {
    return NextResponse.json(
      { error: `Date range must be between ${MIN_DAYS} and ${MAX_DAYS} days.` },
      { status: 400 }
    )
  }

  const [healthScores, reviews, publications, audits] = await Promise.all([
    db.healthScore.findMany({
      where: { businessId: id, computedAt: { gte: fromDate, lte: toDate } },
      orderBy: { computedAt: "asc" },
      select: { score: true, computedAt: true },
    }),
    db.review.findMany({
      where: { businessId: id, reviewDate: { gte: fromDate, lte: toDate } },
      select: { starRating: true, reviewDate: true },
    }),
    db.postPublication.findMany({
      where: {
        publishedAt: { gte: fromDate, lte: toDate },
        status: "SUCCESS",
        post: { businessId: id },
      },
      select: {
        platform: true,
        likesCount: true,
        commentsCount: true,
        sharesCount: true,
        reachCount: true,
      },
    }),
    db.auditReport.findMany({
      where: {
        businessId: id,
        status: "COMPLETED",
        createdAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        createdAt: true,
        profileQualityScore: true,
        seoStrengthScore: true,
        reputationScore: true,
        activityLevelScore: true,
        competitorPositionScore: true,
        actionItems: true,
      },
    }),
  ])

  const avgRating =
    reviews.length > 0
      ? reviews.reduce((sum, r) => sum + r.starRating, 0) / reviews.length
      : 0
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const byRating: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  reviews.forEach((r) => { byRating[r.starRating] = (byRating[r.starRating] ?? 0) + 1 })

  type PlatformStats = { count: number; likes: number; comments: number; shares: number; reach: number }
  const platformMap: Record<string, PlatformStats> = {}
  publications.forEach((p) => {
    if (!platformMap[p.platform]) {
      platformMap[p.platform] = { count: 0, likes: 0, comments: 0, shares: 0, reach: 0 }
    }
    platformMap[p.platform].count += 1
    platformMap[p.platform].likes += p.likesCount
    platformMap[p.platform].comments += p.commentsCount
    platformMap[p.platform].shares += p.sharesCount
    platformMap[p.platform].reach += p.reachCount
  })

  const analyticsData: AnalyticsData = {
    businessName: business.name,
    period: { from: fromDate.toISOString(), to: toDate.toISOString(), days: diffDays },
    healthScoreTrend: healthScores.map((h) => ({
      date: h.computedAt.toISOString(),
      score: h.score,
    })),
    reviewStats: {
      total: reviews.length,
      avgRating: Math.round(avgRating * 10) / 10,
      newThisWeek: reviews.filter((r) => new Date(r.reviewDate) >= oneWeekAgo).length,
      byRating,
    },
    postingStats: {
      totalPublications: publications.length,
      byPlatform: platformMap,
    },
    auditHistory: audits.map((a) => ({
      id: a.id,
      createdAt: a.createdAt.toISOString(),
      scores: {
        profileQuality: a.profileQualityScore,
        seoStrength: a.seoStrengthScore,
        reputation: a.reputationScore,
        activityLevel: a.activityLevelScore,
        competitorPosition: a.competitorPositionScore,
      },
      actionItemCount: Array.isArray(a.actionItems) ? (a.actionItems as unknown[]).length : 0,
    })),
  }

  const safeName = (business.name ?? "analytics").replace(/[^a-z0-9]/gi, "_").toLowerCase()

  if (format === "csv") {
    const csv = buildCsv(analyticsData)
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName}_analytics.csv"`,
      },
    })
  }

  // PDF
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pdfBuffer = await renderToBuffer(
      React.createElement(AnalyticsPdf, { data: analyticsData }) as any
    )
    return new Response(pdfBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}_analytics.pdf"`,
      },
    })
  } catch {
    return NextResponse.json({ error: "PDF generation failed. Please try CSV export." }, { status: 500 })
  }
})
