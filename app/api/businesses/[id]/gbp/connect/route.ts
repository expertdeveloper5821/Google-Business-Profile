import { NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { env } from "@/lib/env"

// Must match the redirect URI registered in Google Cloud Console.
// Defined here (not imported from the callback route) to avoid pulling the
// entire sync chain into this module at load time.
const REDIRECT_URI = `${env.NEXTAUTH_URL ?? "http://localhost:3000"}/api/gbp/callback`

type Ctx = { params: Promise<{ id: string }> }

const GBP_SCOPES = [
  "https://www.googleapis.com/auth/business.manage",
].join(" ")

// POST /api/businesses/:id/gbp/connect
// Returns a Google OAuth URL. The frontend redirects the user there.
// State = base64(businessId:nonce) — validated in the callback to prevent CSRF.
export const POST = requirePermission<Ctx>("gbp:connect")(
  async (_req, { params }) => {
    const session = await auth()
    const { id: businessId } = await params
    const userId = session!.user.id
    const role = session!.user.role

    // Verify the business belongs to this user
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
    const existing = await db.gbpConnection.findUnique({
      where: { businessId },
    })
    if (existing && existing.syncStatus !== "DISCONNECTED") {
      return NextResponse.json(
        { error: "Business already has an active GBP connection." },
        { status: 409 }
      )
    }

    const nonce = randomBytes(16).toString("hex")
    const state = Buffer.from(`${businessId}:${nonce}`).toString("base64url")

    const params_ = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      scope: GBP_SCOPES,
      access_type: "offline",
      prompt: "consent",
      state,
    })

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params_}`

    const response = NextResponse.json({ data: { authUrl } })
    console.log('sync response', response);
    // Store the nonce in a short-lived httpOnly cookie for CSRF validation
    response.cookies.set(`gbp_oauth_nonce_${businessId}`, nonce, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 600, // 10 minutes
      path: "/",
      secure: process.env.NODE_ENV === "production",
    })

    return response
  }
)
