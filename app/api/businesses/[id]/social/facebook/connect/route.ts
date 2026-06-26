import { NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { FACEBOOK_REDIRECT_URI } from "@/app/api/social/facebook/callback/route"

type Ctx = { params: Promise<{ id: string }> }

// Scopes needed to manage a Facebook Page and its linked Instagram account
const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
].join(",")

// POST /api/businesses/:id/social/facebook/connect
// Returns a Meta OAuth URL. The frontend redirects the user there.
// State = base64url(businessId:nonce) — validated in the callback to prevent CSRF.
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

    // Check if already connected
    const existing = await db.socialConnection.findUnique({
      where: { businessId_platform: { businessId, platform: "FACEBOOK" } },
    })
    if (existing && existing.status === "CONNECTED") {
      return NextResponse.json(
        { error: "Facebook is already connected for this business." },
        { status: 409 }
      )
    }

    const nonce = randomBytes(16).toString("hex")
    const state = Buffer.from(`${businessId}:${nonce}`).toString("base64url")

    const authUrl =
      `https://www.facebook.com/v19.0/dialog/oauth?` +
      new URLSearchParams({
        client_id: process.env.META_APP_ID!,
        redirect_uri: FACEBOOK_REDIRECT_URI,
        scope: META_SCOPES,
        response_type: "code",
        state,
      })

    const response = NextResponse.json({ data: { authUrl } })

    // Store nonce in a short-lived httpOnly cookie for CSRF validation
    response.cookies.set(`fb_oauth_nonce_${businessId}`, nonce, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 600, // 10 minutes
      path: "/",
      secure: process.env.NODE_ENV === "production",
    })

    return response
  }
)
