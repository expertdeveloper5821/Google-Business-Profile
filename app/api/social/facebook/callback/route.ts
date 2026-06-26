import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { encryptToken } from "@/lib/token-encryption"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"
import {
  getLongLivedPageToken,
  getPageInfo,
  getLinkedInstagramAccount,
} from "@/lib/social/facebook"

// Fixed redirect URI — must be registered in Meta Developer Console exactly:
//   http://localhost:3000/api/social/facebook/callback   (development)
//   https://<your-domain>/api/social/facebook/callback   (production)
export const FACEBOOK_REDIRECT_URI = `${env.NEXTAUTH_URL ?? "http://localhost:3000"}/api/social/facebook/callback`

// GET /api/social/facebook/callback?code=...&state=...
// Handles the Meta OAuth redirect for all businesses.
// businessId is extracted from the state param set by /api/businesses/:id/social/facebook/connect.
export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.redirect(new URL("/api/auth/signin", req.url))
  }

  const { searchParams } = new URL(req.url)
  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const oauthError = searchParams.get("error")

  // Decode state to extract businessId and nonce
  let businessId = ""
  let stateNonce = ""
  try {
    const decoded = Buffer.from(state ?? "", "base64url").toString("utf-8")
    const colonIndex = decoded.indexOf(":")
    businessId = decoded.slice(0, colonIndex)
    stateNonce = decoded.slice(colonIndex + 1)
  } catch {
    return NextResponse.redirect(new URL("/dashboard/businesses", req.url))
  }

  const dashboardUrl = new URL(
    `/dashboard/businesses/${businessId}/social`,
    req.url
  )

  if (oauthError) {
    dashboardUrl.searchParams.set("error", oauthError)
    return NextResponse.redirect(dashboardUrl)
  }

  if (!code || !businessId) {
    dashboardUrl.searchParams.set("error", "missing_params")
    return NextResponse.redirect(dashboardUrl)
  }

  // Validate CSRF nonce stored by the connect route
  const nonceCookie = req.cookies.get(`fb_oauth_nonce_${businessId}`)?.value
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

  // Exchange code for short-lived user token
  let shortLivedToken: string
  let selectedPageId: string

  try {
    const tokenRes = await fetch(
      `https://graph.facebook.com/v19.0/oauth/access_token?` +
        new URLSearchParams({
          client_id: process.env.META_APP_ID!,
          client_secret: process.env.META_APP_SECRET!,
          redirect_uri: FACEBOOK_REDIRECT_URI,
          code,
        })
    )

    if (!tokenRes.ok) throw new Error(`Token exchange failed: ${tokenRes.status}`)

    const tokenData = (await tokenRes.json()) as {
      access_token: string
      error?: { message: string }
    }

    if (tokenData.error) throw new Error(tokenData.error.message)
    shortLivedToken = tokenData.access_token
  } catch {
    dashboardUrl.searchParams.set("error", "token_exchange_failed")
    return redirectWithCookieCleared(req.url, dashboardUrl, businessId)
  }

  // Fetch the user's Pages to find the one the user picked
  try {
    const pagesRes = await fetch(
      `https://graph.facebook.com/v19.0/me/accounts?` +
        new URLSearchParams({ access_token: shortLivedToken })
    )
    if (!pagesRes.ok) throw new Error("Pages fetch failed")

    const pagesData = (await pagesRes.json()) as {
      data?: Array<{ id: string; name: string }>
    }

    const pages = pagesData.data ?? []
    if (pages.length === 0) {
      dashboardUrl.searchParams.set("error", "no_pages")
      return redirectWithCookieCleared(req.url, dashboardUrl, businessId)
    }

    // Use first page — in production a page-picker UI would allow selection
    selectedPageId = pages[0].id
  } catch {
    dashboardUrl.searchParams.set("error", "pages_fetch_failed")
    return redirectWithCookieCleared(req.url, dashboardUrl, businessId)
  }

  // Exchange for permanent page token and fetch page metadata
  let pageToken: string
  let tokenExpiry: Date
  let pageName: string
  let pageImageUrl: string | null

  try {
    const result = await getLongLivedPageToken(selectedPageId, shortLivedToken)
    pageToken = result.pageToken
    tokenExpiry = result.expiry

    const info = await getPageInfo(selectedPageId, pageToken)
    pageName = info.name
    pageImageUrl = info.imageUrl
  } catch {
    dashboardUrl.searchParams.set("error", "page_token_failed")
    return redirectWithCookieCleared(req.url, dashboardUrl, businessId)
  }

  // Persist Facebook connection
  await db.socialConnection.upsert({
    where: { businessId_platform: { businessId, platform: "FACEBOOK" } },
    create: {
      businessId,
      platform: "FACEBOOK",
      platformPageId: selectedPageId,
      pageName,
      pageImageUrl,
      accessTokenEnc: encryptToken(pageToken),
      tokenExpiry,
      status: "CONNECTED",
    },
    update: {
      platformPageId: selectedPageId,
      pageName,
      pageImageUrl,
      accessTokenEnc: encryptToken(pageToken),
      tokenExpiry,
      status: "CONNECTED",
    },
  })

  await appendAuditLog({
    userId,
    businessId,
    action: "SOCIAL_CONNECT",
    resourceType: "SocialConnection",
    resourceId: businessId,
    metadata: { platform: "FACEBOOK", pageId: selectedPageId, pageName },
  })

  // Opportunistically link Instagram if the page has one
  try {
    const ig = await getLinkedInstagramAccount(selectedPageId, pageToken)
    if (ig) {
      await db.socialConnection.upsert({
        where: { businessId_platform: { businessId, platform: "INSTAGRAM" } },
        create: {
          businessId,
          platform: "INSTAGRAM",
          platformPageId: ig.igUserId,
          pageName: ig.name,
          pageImageUrl: ig.imageUrl,
          accessTokenEnc: encryptToken(pageToken),
          tokenExpiry,
          status: "CONNECTED",
        },
        update: {
          platformPageId: ig.igUserId,
          pageName: ig.name,
          pageImageUrl: ig.imageUrl,
          accessTokenEnc: encryptToken(pageToken),
          tokenExpiry,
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
    }
  } catch {
    // Non-fatal — Instagram link is best-effort; user can retry via Instagram connect
  }

  return redirectWithCookieCleared(req.url, dashboardUrl, businessId)
}

function redirectWithCookieCleared(
  requestUrl: string,
  target: URL,
  businessId: string
): NextResponse {
  const response = NextResponse.redirect(target)
  response.cookies.delete(`fb_oauth_nonce_${businessId}`)
  return response
}
