import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { encryptToken } from "@/lib/token-encryption"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"
import {
  syncBusinessInfo,
  syncReviews,
  syncPhotos,
  syncInsights,
  resolveGbpLocationId,
} from "@/lib/gbp/sync"

// Fixed redirect URI — must be registered in Google Cloud Console as-is:
//   http://localhost:3000/api/gbp/callback   (development)
//   https://<your-domain>/api/gbp/callback   (production)
export const REDIRECT_URI = `${env.NEXTAUTH_URL ?? "http://localhost:3000"}/api/gbp/callback`

// GET /api/gbp/callback?code=...&state=...
// Single fixed OAuth callback for all GBP connect flows.
// businessId is extracted from the state param (set by /api/businesses/:id/gbp/connect).
export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.redirect(new URL("/api/auth/signin", req.url))
  }

  const { searchParams } = new URL(req.url)
  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const oauthError = searchParams.get("error")

  // Decode state to get businessId early (needed for redirect URL construction)
  let businessId = ""
  let stateNonce = ""
  try {
    const decoded = Buffer.from(state ?? "", "base64url").toString("utf-8")
    const colonIndex = decoded.indexOf(":")
    businessId = decoded.slice(0, colonIndex)
    stateNonce = decoded.slice(colonIndex + 1)
  } catch {
    // Can't even build a redirect — fall back to businesses list
    return NextResponse.redirect(new URL("/dashboard/businesses", req.url))
  }

  const dashboardUrl = new URL(`/dashboard/businesses/${businessId}/gbp`, req.url)

  if (oauthError) {
    dashboardUrl.searchParams.set("error", oauthError)
    return NextResponse.redirect(dashboardUrl)
  }

  if (!code || !businessId) {
    dashboardUrl.searchParams.set("error", "missing_params")
    return NextResponse.redirect(dashboardUrl)
  }

  // Validate CSRF nonce stored in cookie by the connect route
  const nonceCookie = req.cookies.get(`gbp_oauth_nonce_${businessId}`)?.value
  if (!nonceCookie || stateNonce !== nonceCookie) {
    dashboardUrl.searchParams.set("error", "state_mismatch")
    return NextResponse.redirect(dashboardUrl)
  }

  // Verify business ownership
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
  })
  if (!business) {
    dashboardUrl.searchParams.set("error", "business_not_found")
    return NextResponse.redirect(dashboardUrl)
  }

  const userId = session.user.id
  const role = session.user.role
  if (
    role !== "ADMIN" &&
    business.ownerId !== userId &&
    business.agencyId !== userId
  ) {
    dashboardUrl.searchParams.set("error", "forbidden")
    return NextResponse.redirect(dashboardUrl)
  }

  // Exchange code for tokens — must use the same fixed redirect URI
  let accessToken: string
  let refreshToken: string | undefined
  let expiresIn: number
  let scopes: string[]

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code",
      }),
    })

    if (!tokenRes.ok) {
      throw new Error(`Token exchange failed: ${tokenRes.status}`)
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string
      refresh_token?: string
      expires_in: number
      scope: string
    }

    accessToken = tokenData.access_token
    refreshToken = tokenData.refresh_token
    expiresIn = tokenData.expires_in ?? 3600
    scopes = tokenData.scope?.split(" ") ?? []
  } catch {
    dashboardUrl.searchParams.set("error", "token_exchange_failed")
    return NextResponse.redirect(dashboardUrl)
  }

  if (!refreshToken) {
    dashboardUrl.searchParams.set("error", "no_refresh_token")
    return NextResponse.redirect(dashboardUrl)
  }

  // Resolve GBP location ID using the current Account Management + Business
  // Information v1 APIs (the old mybusiness v4 listing endpoints are deprecated).
  const { locationId: resolved } = await resolveGbpLocationId(accessToken)
  const gbpLocationId = resolved ?? "pending"

  const tokenExpiry = new Date(Date.now() + expiresIn * 1000)

  await db.gbpConnection.upsert({
    where: { businessId },
    create: {
      businessId,
      gbpLocationId,
      accessTokenEnc: encryptToken(accessToken),
      refreshTokenEnc: encryptToken(refreshToken),
      tokenExpiry,
      scopes,
      syncStatus: "PENDING",
    },
    update: {
      gbpLocationId,
      accessTokenEnc: encryptToken(accessToken),
      refreshTokenEnc: encryptToken(refreshToken),
      tokenExpiry,
      scopes,
      syncStatus: "PENDING",
      syncError: null,
    },
  })

  await appendAuditLog({
    userId,
    businessId,
    action: "GBP_CONNECT",
    resourceType: "GbpConnection",
    resourceId: businessId,
    metadata: { gbpLocationId },
  })

  // Run initial sync before redirecting so the dashboard shows real data
  // immediately. syncBusinessInfo runs first because it may resolve a
  // "pending" locationId that the other three functions depend on.
  try {
    await syncBusinessInfo(businessId)
  } catch {
    // Non-fatal — cron will retry
  }
  await Promise.allSettled([
    syncReviews(businessId),
    syncPhotos(businessId),
    syncInsights(businessId),
  ])

  const response = NextResponse.redirect(dashboardUrl)
  response.cookies.delete(`gbp_oauth_nonce_${businessId}`)
  return response
}
