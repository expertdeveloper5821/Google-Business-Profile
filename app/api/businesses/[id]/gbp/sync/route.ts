import { NextResponse } from "next/server"
import { requirePermission } from "@/lib/rbac"
import { db } from "@/lib/db"
import { auth } from "@/auth"
import {
  syncBusinessInfo,
  syncReviews,
  syncPhotos,
  syncInsights,
} from "@/lib/gbp/sync"

type Ctx = { params: Promise<{ id: string }> }

// POST /api/businesses/:id/gbp/sync
// Manually re-triggers the full GBP sync (business info, reviews, photos,
// insights). Useful after fixing GCP API access without needing to disconnect
// and reconnect.
export const POST = requirePermission<Ctx>("gbp:connect")(
  async (_req, { params }) => {
    const session = await auth()
    const { id: businessId } = await params
    const userId = session!.user.id
    const role = session!.user.role

    const business = await db.businessProfile.findUnique({
      where: { id: businessId, isActive: true },
      select: { id: true, ownerId: true, agencyId: true },
    })
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 })
    }
    if (
      role !== "ADMIN" &&
      business.ownerId !== userId &&
      business.agencyId !== userId
    ) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 })
    }

    const RETRY_COOLDOWN_MS = 90_000 // 90 s — well within Google's per-minute quota window

    const connection = await db.gbpConnection.findUnique({
      where: { businessId },
      select: { syncStatus: true, updatedAt: true },
    })
    if (!connection || connection.syncStatus === "DISCONNECTED") {
      return NextResponse.json(
        { error: "No active GBP connection found." },
        { status: 422 }
      )
    }

    // Prevent rapid retries that would exhaust the Google API per-minute quota
    const msSinceLastUpdate = Date.now() - connection.updatedAt.getTime()
    if (connection.syncStatus === "ERROR" && msSinceLastUpdate < RETRY_COOLDOWN_MS) {
      const waitSec = Math.ceil((RETRY_COOLDOWN_MS - msSinceLastUpdate) / 1000)
      return NextResponse.json(
        { error: `Please wait ${waitSec} seconds before retrying to avoid API rate limits.` },
        { status: 429 }
      )
    }

    // Reset error state so the UI shows progress immediately
    await db.gbpConnection.update({
      where: { businessId },
      data: { syncStatus: "PENDING", syncError: null },
    })

    // Run syncBusinessInfo first — it may resolve a pending location ID
    // that the other three depend on.
    try {
      await syncBusinessInfo(businessId)
    } catch {
      // Error is stored in DB by syncBusinessInfo — return current state below
    }

    await Promise.allSettled([
      syncReviews(businessId),
      syncPhotos(businessId),
      syncInsights(businessId),
    ])

    // Return the latest connection state so the client can update immediately
    const updated = await db.gbpConnection.findUnique({
      where: { businessId },
      select: {
        syncStatus: true,
        syncError: true,
        lastSyncedAt: true,
        gbpLocationId: true,
        createdAt: true,
      },
    })

    return NextResponse.json({
      data: {
        connected: updated?.syncStatus !== "DISCONNECTED",
        syncStatus: updated?.syncStatus ?? null,
        syncError: updated?.syncError ?? null,
        lastSyncedAt: updated?.lastSyncedAt ?? null,
        gbpLocationId: updated?.gbpLocationId ?? null,
        connectedAt: updated?.createdAt ?? null,
      },
    })
  }
)
