import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { decryptToken } from "@/lib/token-encryption"
import { appendAuditLog } from "@/lib/audit-log"
import { requirePermission } from "@/lib/rbac"
import { revokeFacebookToken } from "@/lib/social/facebook"

type Ctx = { params: Promise<{ id: string; platform: string }> }

const ALLOWED_PLATFORMS = ["FACEBOOK", "INSTAGRAM"] as const
type Platform = (typeof ALLOWED_PLATFORMS)[number]

// POST /api/businesses/:id/social/:platform/disconnect
// Revokes the Meta token and marks the connection as DISCONNECTED.
// Disconnecting Facebook also disconnects Instagram (shared token).
export const POST = requirePermission<Ctx>("social:disconnect")(
  async (_req, { params }) => {
    const session = await auth()
    const { id: businessId, platform: rawPlatform } = await params
    const userId = session!.user.id
    const role = session!.user.role

    const platform = rawPlatform.toUpperCase() as Platform
    if (!ALLOWED_PLATFORMS.includes(platform)) {
      return NextResponse.json(
        { error: `Unknown platform: ${rawPlatform}` },
        { status: 400 }
      )
    }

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

    const connection = await db.socialConnection.findUnique({
      where: { businessId_platform: { businessId, platform } },
    })
    if (!connection) {
      return NextResponse.json(
        { error: `No ${platform} connection found.` },
        { status: 404 }
      )
    }

    // Revoke the Meta token — best effort
    if (platform === "FACEBOOK" && connection.accessTokenEnc) {
      try {
        const token = decryptToken(connection.accessTokenEnc)
        await revokeFacebookToken(token)
      } catch {
        // Non-fatal: token will expire naturally
      }
    }

    // Mark the connection disconnected and clear the token
    await db.socialConnection.update({
      where: { businessId_platform: { businessId, platform } },
      data: {
        accessTokenEnc: "",
        tokenExpiry: null,
        status: "DISCONNECTED",
        lastSyncedAt: null,
      },
    })

    await appendAuditLog({
      userId,
      businessId,
      action: "SOCIAL_DISCONNECT",
      resourceType: "SocialConnection",
      resourceId: businessId,
      metadata: { platform },
    })

    // Disconnecting Facebook also invalidates the shared Instagram token
    if (platform === "FACEBOOK") {
      const igConnection = await db.socialConnection.findUnique({
        where: { businessId_platform: { businessId, platform: "INSTAGRAM" } },
      })
      if (igConnection && igConnection.status === "CONNECTED") {
        await db.socialConnection.update({
          where: { businessId_platform: { businessId, platform: "INSTAGRAM" } },
          data: {
            accessTokenEnc: "",
            tokenExpiry: null,
            status: "DISCONNECTED",
            lastSyncedAt: null,
          },
        })

        await appendAuditLog({
          userId,
          businessId,
          action: "SOCIAL_DISCONNECT",
          resourceType: "SocialConnection",
          resourceId: businessId,
          metadata: { platform: "INSTAGRAM", reason: "facebook_disconnected" },
        })
      }
    }

    return NextResponse.json({ data: { disconnected: true, platform } })
  }
)
