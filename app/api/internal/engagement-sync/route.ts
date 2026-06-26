import { NextResponse } from "next/server"
import { createHmac, timingSafeEqual } from "crypto"
import { db } from "@/lib/db"
import { env } from "@/lib/env"

function validateHmac(body: string, signature: string | null): boolean {
  const secret = env.N8N_WEBHOOK_SECRET
  if (!signature || !secret) return false
  const expected = createHmac("sha256", secret).update(body).digest("hex")
  const incoming = signature.startsWith("sha256=") ? signature.slice(7) : signature
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(incoming, "hex"))
  } catch {
    return false
  }
}

interface PublicationMetrics {
  publicationId: string
  likesCount?: number
  commentsCount?: number
  sharesCount?: number
  reachCount?: number
}

interface EngagementSyncPayload {
  publications: PublicationMetrics[]
}

// POST /api/internal/engagement-sync
// Called by n8n when it has fetched fresh engagement metrics for a batch of publications.
// Validates HMAC-SHA256 before any DB write.
export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-n8n-signature")

  if (!validateHmac(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }

  let payload: EngagementSyncPayload
  try {
    payload = JSON.parse(rawBody) as EngagementSyncPayload
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  if (!Array.isArray(payload.publications) || payload.publications.length === 0) {
    return NextResponse.json(
      { error: "publications array is required and must be non-empty." },
      { status: 422 }
    )
  }

  const syncedAt = new Date()
  let updated = 0

  // Process each publication update individually so a single bad ID doesn't abort the batch
  for (const item of payload.publications) {
    if (!item.publicationId) continue

    try {
      await db.postPublication.update({
        where: { id: item.publicationId },
        data: {
          likesCount: item.likesCount ?? undefined,
          commentsCount: item.commentsCount ?? undefined,
          sharesCount: item.sharesCount ?? undefined,
          reachCount: item.reachCount ?? undefined,
          metricsSyncedAt: syncedAt,
        },
      })
      updated++
    } catch {
      // Non-fatal — unknown IDs are skipped
    }
  }

  return NextResponse.json({ data: { updated, total: payload.publications.length } })
}
