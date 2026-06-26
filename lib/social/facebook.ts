const GRAPH_API = "https://graph.facebook.com/v19.0"

export interface SocialPublishResult {
  platformPostId: string
  publishedAt: Date
}

export class FacebookApiError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
    public readonly subcode?: number
  ) {
    super(message)
    this.name = "FacebookApiError"
  }
}

/**
 * Publishes a text post to a Facebook Page feed.
 * Returns the new post ID and timestamp on success; throws FacebookApiError on failure.
 */
export async function publishFacebookPost(
  pageId: string,
  accessToken: string,
  content: string
): Promise<SocialPublishResult> {
  const res = await fetch(`${GRAPH_API}/${pageId}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: content, access_token: accessToken }),
  })

  const data = (await res.json()) as {
    id?: string
    error?: { message: string; code: number; error_subcode?: number }
  }

  if (!res.ok || !data.id) {
    throw new FacebookApiError(
      data.error?.message ?? `Facebook API error ${res.status}`,
      data.error?.code,
      data.error?.error_subcode
    )
  }

  return { platformPostId: data.id, publishedAt: new Date() }
}

/**
 * Exchanges a short-lived user token for a long-lived page access token.
 * Returns the page token and its expiry (60 days from now).
 */
export async function getLongLivedPageToken(
  pageId: string,
  shortLivedToken: string
): Promise<{ pageToken: string; expiry: Date }> {
  // Step 1: exchange short-lived user token for long-lived user token
  const llRes = await fetch(
    `${GRAPH_API}/oauth/access_token?` +
      new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: process.env.META_APP_ID!,
        client_secret: process.env.META_APP_SECRET!,
        fb_exchange_token: shortLivedToken,
      })
  )

  if (!llRes.ok) {
    throw new FacebookApiError("Failed to exchange for long-lived token")
  }

  const llData = (await llRes.json()) as { access_token: string }

  // Step 2: fetch permanent page token using the long-lived user token
  const pageRes = await fetch(
    `${GRAPH_API}/${pageId}?` +
      new URLSearchParams({
        fields: "access_token",
        access_token: llData.access_token,
      })
  )

  if (!pageRes.ok) {
    throw new FacebookApiError("Failed to fetch page access token")
  }

  const pageData = (await pageRes.json()) as { access_token: string }

  // Page tokens are typically permanent; set expiry to 60 days as a safe upper bound
  const expiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
  return { pageToken: pageData.access_token, expiry }
}

/**
 * Fetches the basic page info (name, picture) for the given page.
 */
export async function getPageInfo(
  pageId: string,
  pageAccessToken: string
): Promise<{ name: string; imageUrl: string | null }> {
  const res = await fetch(
    `${GRAPH_API}/${pageId}?` +
      new URLSearchParams({
        fields: "name,picture{url}",
        access_token: pageAccessToken,
      })
  )

  if (!res.ok) {
    throw new FacebookApiError("Failed to fetch page info")
  }

  const data = (await res.json()) as {
    name: string
    picture?: { data?: { url?: string } }
  }

  return {
    name: data.name,
    imageUrl: data.picture?.data?.url ?? null,
  }
}

/**
 * Fetches the Instagram Business Account linked to the given Facebook Page.
 * Returns null if no linked Instagram account exists.
 */
export async function getLinkedInstagramAccount(
  pageId: string,
  pageAccessToken: string
): Promise<{ igUserId: string; name: string; imageUrl: string | null } | null> {
  const res = await fetch(
    `${GRAPH_API}/${pageId}?` +
      new URLSearchParams({
        fields: "instagram_business_account{id,name,profile_picture_url}",
        access_token: pageAccessToken,
      })
  )

  if (!res.ok) return null

  const data = (await res.json()) as {
    instagram_business_account?: {
      id: string
      name?: string
      profile_picture_url?: string
    }
  }

  const ig = data.instagram_business_account
  if (!ig?.id) return null

  return {
    igUserId: ig.id,
    name: ig.name ?? ig.id,
    imageUrl: ig.profile_picture_url ?? null,
  }
}

/**
 * Revokes a Meta user access token via the Graph API.
 * Non-throwing — failure is logged, not propagated.
 */
export async function revokeFacebookToken(accessToken: string): Promise<void> {
  try {
    await fetch(
      `${GRAPH_API}/me/permissions?` +
        new URLSearchParams({ access_token: accessToken }),
      { method: "DELETE" }
    )
  } catch {
    // Best-effort — token will expire naturally
  }
}
