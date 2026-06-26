import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { syncBusinessInfo, syncReviews, syncInsights } from "@/lib/gbp/sync"

const SYNC_INTERVAL_24H_MS = 24 * 60 * 60 * 1000
const SYNC_INTERVAL_60MIN_MS = 60 * 60 * 1000

// GET /api/cron/gbp-sync
// Called every minute by Vercel Cron. Internally gates:
//   - syncBusinessInfo + syncInsights  → at most once every 24 h per connection
//   - syncReviews                      → at most once every 60 min per connection
export async function GET(req: NextRequest) {
  // Validate Vercel Cron secret (present when CRON_SECRET env var is set)
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const authHeader = req.headers.get("authorization")
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const now = new Date()

  // Select all active, non-error connections that have tokens.
  // ERROR connections are skipped — they require manual retry via the UI
  // and should not burn API quota on automatic retries.
  const connections = await db.gbpConnection.findMany({
    where: {
      syncStatus: { notIn: ["DISCONNECTED", "ERROR"] },
      refreshTokenEnc: { not: "" },
      gbpLocationId: { not: "pending" },
    },
    select: {
      businessId: true,
      lastSyncedAt: true,
    },
  })

  const results = await Promise.allSettled(
    connections.map(async (conn) => {
      const lastSync = conn.lastSyncedAt?.getTime() ?? 0
      const elapsed = now.getTime() - lastSync

      const needs24h = elapsed >= SYNC_INTERVAL_24H_MS
      const needs60min = elapsed >= SYNC_INTERVAL_60MIN_MS

      if (!needs60min) return { businessId: conn.businessId, action: "skipped" }

      const tasks: Promise<void>[] = []

      if (needs60min) tasks.push(syncReviews(conn.businessId))
      if (needs24h) {
        tasks.push(syncBusinessInfo(conn.businessId))
        tasks.push(syncInsights(conn.businessId))
      }

      await Promise.allSettled(tasks)

      return {
        businessId: conn.businessId,
        action: needs24h ? "full_sync" : "reviews_only",
      }
    })
  )

  const summary = results.map((r) =>
    r.status === "fulfilled" ? r.value : { error: String(r.reason) }
  )

  return NextResponse.json({
    data: {
      processed: connections.length,
      summary,
      runAt: now.toISOString(),
    },
  })
}
