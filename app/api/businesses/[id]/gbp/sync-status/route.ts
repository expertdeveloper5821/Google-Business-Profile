import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

// GET /api/businesses/:id/gbp/sync-status
// Returns the current GBP connection status and last sync time.
export const GET = requirePermission<Ctx>("gbp:connect")(
  async (_req, { params }) => {
    const session = await auth()
    const { id: businessId } = await params
    const userId = session!.user.id
    const role = session!.user.role

    const business = await db.businessProfile.findUnique({
      where: { id: businessId, isActive: true },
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

    const connection = await db.gbpConnection.findUnique({
      where: { businessId },
      select: {
        syncStatus: true,
        syncError: true,
        lastSyncedAt: true,
        gbpLocationId: true,
        createdAt: true,
      },
    })

    if (!connection) {
      return NextResponse.json({
        data: { connected: false, syncStatus: null, lastSyncedAt: null },
      })
    }

    const isConnected =
      connection.syncStatus !== "DISCONNECTED" &&
      connection.syncStatus !== null

    return NextResponse.json({
      data: {
        connected: isConnected,
        syncStatus: connection.syncStatus,
        syncError: connection.syncError,
        lastSyncedAt: connection.lastSyncedAt,
        gbpLocationId: connection.gbpLocationId,
        connectedAt: connection.createdAt,
      },
    })
  }
)
