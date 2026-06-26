import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { env } from "@/lib/env"

// GET /api/internal/pending-publications
// Returns post publications from the last 7 days that need engagement metric sync:
// either never synced (metricsSyncedAt null) or last synced more than 24 hours ago.
// Called by n8n on a schedule to determine which publications to fetch metrics for.
export async function GET(req: Request) {
  // Validate the cron/internal caller using the CRON_SECRET Bearer token
  const authorization = req.headers.get("authorization")
  const cronSecret = env.CRON_SECRET
  if (cronSecret && authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 })
  }

  const now = new Date()
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)

  const publications = await db.postPublication.findMany({
    where: {
      status: "SUCCESS",
      publishedAt: { gte: sevenDaysAgo },
      OR: [
        { metricsSyncedAt: null },
        { metricsSyncedAt: { lt: oneDayAgo } },
      ],
    },
    select: {
      id: true,
      platform: true,
      platformPostId: true,
      publishedAt: true,
      metricsSyncedAt: true,
      post: {
        select: {
          businessId: true,
        },
      },
    },
    orderBy: { publishedAt: "desc" },
    take: 200,
  })

  // Attach social connection data so n8n can use the right access token per publication
  const enriched = await Promise.all(
    publications.map(async (pub) => {
      const conn = await db.socialConnection.findUnique({
        where: {
          businessId_platform: {
            businessId: pub.post.businessId,
            platform: pub.platform,
          },
        },
        select: { platformPageId: true, status: true },
      })

      return {
        publicationId: pub.id,
        platform: pub.platform,
        platformPostId: pub.platformPostId,
        businessId: pub.post.businessId,
        pageId: conn?.platformPageId ?? null,
        connectionStatus: conn?.status ?? "UNKNOWN",
        publishedAt: pub.publishedAt,
        metricsSyncedAt: pub.metricsSyncedAt,
      }
    })
  )

  // Only return publications for businesses with active social connections
  const actionable = enriched.filter((p) => p.connectionStatus === "CONNECTED")

  return NextResponse.json({ data: { publications: actionable } })
}
