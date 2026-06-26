import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { publishPost } from "@/lib/scheduler/publish"

// GET /api/cron/publish-scheduled
// Called every minute by Vercel Cron. Selects posts due for publishing and dispatches them.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const authHeader = req.headers.get("authorization")
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const now = new Date()

  const duePosts = await db.scheduledPost.findMany({
    where: {
      status: "SCHEDULED",
      scheduledAt: { lte: now },
    },
  })

  await db.scheduledPost.updateMany({
    where: { id: { in: duePosts.map((p) => p.id) } },
    data: { status: "PUBLISHING" },
  })

  const results = await Promise.allSettled(
    duePosts.map((post) => publishPost({ ...post, status: "PUBLISHING" }))
  )

  const summary = results.map((r, i) => ({
    postId: duePosts[i].id,
    result: r.status === "fulfilled" ? "ok" : String((r as PromiseRejectedResult).reason),
  }))

  return NextResponse.json({
    data: {
      processed: duePosts.length,
      summary,
      runAt: now.toISOString(),
    },
  })
}
