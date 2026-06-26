import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { decryptToken, encryptToken } from "@/lib/token-encryption"
import { appendAuditLog } from "@/lib/audit-log"
import { requirePermission } from "@/lib/rbac"
import { getLinkedInstagramAccount } from "@/lib/social/facebook"

type Ctx = { params: Promise<{ id: string }> }

// POST /api/businesses/:id/social/instagram/connect
// Links the Instagram Business Account that is attached to the already-connected
// Facebook Page. Facebook must be connected first.
export const POST = requirePermission<Ctx>("social:connect")(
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

    // Facebook must already be connected to derive the Instagram account
    const fbConnection = await db.socialConnection.findUnique({
      where: { businessId_platform: { businessId, platform: "FACEBOOK" } },
    })
    if (!fbConnection || fbConnection.status !== "CONNECTED") {
      return NextResponse.json(
        { error: "Facebook must be connected before linking Instagram." },
        { status: 409 }
      )
    }

    let pageAccessToken: string
    try {
      pageAccessToken = decryptToken(fbConnection.accessTokenEnc)
    } catch {
      return NextResponse.json(
        { error: "Facebook token is invalid. Please reconnect Facebook." },
        { status: 422 }
      )
    }

    // Look up Instagram Business Account linked to the Facebook Page
    const ig = await getLinkedInstagramAccount(
      fbConnection.platformPageId,
      pageAccessToken
    )
    if (!ig) {
      return NextResponse.json(
        {
          error:
            "No Instagram Business Account found linked to your Facebook Page. " +
            "Make sure the Instagram account is a Business or Creator account and is linked to your Facebook Page.",
        },
        { status: 422 }
      )
    }

    // Reuse the page access token — it grants Instagram permissions too
    await db.socialConnection.upsert({
      where: { businessId_platform: { businessId, platform: "INSTAGRAM" } },
      create: {
        businessId,
        platform: "INSTAGRAM",
        platformPageId: ig.igUserId,
        pageName: ig.name,
        pageImageUrl: ig.imageUrl,
        accessTokenEnc: encryptToken(pageAccessToken),
        tokenExpiry: fbConnection.tokenExpiry,
        status: "CONNECTED",
      },
      update: {
        platformPageId: ig.igUserId,
        pageName: ig.name,
        pageImageUrl: ig.imageUrl,
        accessTokenEnc: encryptToken(pageAccessToken),
        tokenExpiry: fbConnection.tokenExpiry,
        status: "CONNECTED",
      },
    })

    await appendAuditLog({
      userId,
      businessId,
      action: "SOCIAL_CONNECT",
      resourceType: "SocialConnection",
      resourceId: businessId,
      metadata: { platform: "INSTAGRAM", igUserId: ig.igUserId, name: ig.name },
    })

    return NextResponse.json({
      data: { connected: true, platform: "INSTAGRAM", accountName: ig.name },
    })
  }
)
