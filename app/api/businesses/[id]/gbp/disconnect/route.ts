import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { decryptToken } from "@/lib/token-encryption"
import { appendAuditLog } from "@/lib/audit-log"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

// POST /api/businesses/:id/gbp/disconnect
// Revokes the GBP OAuth token and clears the connection record.
export const POST = requirePermission<Ctx>("gbp:disconnect")(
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
    })
    if (!connection) {
      return NextResponse.json(
        { error: "No GBP connection found." },
        { status: 404 }
      )
    }

    // Attempt to revoke the access token at Google — best effort
    try {
      const accessToken = decryptToken(connection.accessTokenEnc)
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`,
        { method: "POST" }
      )
    } catch {
      // Non-fatal: if revocation fails the token will expire naturally
    }

    // Clear tokens and mark disconnected — soft-delete keeps audit history
    await db.gbpConnection.update({
      where: { businessId },
      data: {
        accessTokenEnc: "",
        refreshTokenEnc: "",
        tokenExpiry: null,
        syncStatus: "DISCONNECTED",
        syncError: null,
        lastSyncedAt: null,
      },
    })

    await appendAuditLog({
      userId,
      businessId,
      action: "GBP_DISCONNECT",
      resourceType: "GbpConnection",
      resourceId: businessId,
    })

    return NextResponse.json({ data: { disconnected: true } })
  }
)
