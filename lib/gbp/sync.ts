import { db } from "@/lib/db"
import { encryptToken, decryptToken } from "@/lib/token-encryption"
import { persistHealthScore } from "@/lib/health-score/persist"
import type { GbpConnection } from "@prisma/client"

// ---------------------------------------------------------------------------
// Google API base URLs
// ---------------------------------------------------------------------------
const GBP_ACCOUNTS_URL = "https://mybusiness.googleapis.com/v4/accounts"
const GBP_BUSINESS_INFO_URL =
  "https://mybusinessbusinessinformation.googleapis.com/v1"
const GBP_PERFORMANCE_URL =
  "https://businessprofileperformance.googleapis.com/v1"
// New Account Management API (replaces deprecated mybusiness v4 for listing)
const GBP_ACCOUNT_MGMT_URL =
  "https://mybusinessaccountmanagement.googleapis.com/v1"

// ---------------------------------------------------------------------------
// Helper: merge partial data into BusinessProfile.photos without overwriting
// sibling keys (photos and _insights are written independently).
// ---------------------------------------------------------------------------
async function mergePhotosJson(
  businessId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const existing =
    ((
      await db.businessProfile.findUnique({
        where: { id: businessId },
        select: { photos: true },
      })
    )?.photos as Record<string, unknown> | null) ?? {}

  await db.businessProfile.update({
    where: { id: businessId },
    data: { photos: { ...existing, ...patch } as object },
  })
}

// ---------------------------------------------------------------------------
// Token management
// ---------------------------------------------------------------------------

// Returns a valid (non-expired) plain-text access token, refreshing if needed.
async function getValidAccessToken(connection: GbpConnection): Promise<string> {
  const bufferMs = 60_000 // refresh 1 min before expiry

  if (
    connection.tokenExpiry &&
    connection.tokenExpiry.getTime() > Date.now() + bufferMs
  ) {
    return decryptToken(connection.accessTokenEnc)
  }

  // Token is expired or about to expire — refresh it
  const refreshToken = decryptToken(connection.refreshTokenEnc)

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`GBP token refresh failed (${res.status}): ${body}`)
  }

  const data = (await res.json()) as {
    access_token: string
    expires_in: number
    refresh_token?: string
  }

  const newExpiry = new Date(Date.now() + data.expires_in * 1000)

  await db.gbpConnection.update({
    where: { id: connection.id },
    data: {
      accessTokenEnc: encryptToken(data.access_token),
      tokenExpiry: newExpiry,
      // Some OAuth servers rotate the refresh token
      ...(data.refresh_token && {
        refreshTokenEnc: encryptToken(data.refresh_token),
      }),
    },
  })

  return data.access_token
}

// Marks the connection as errored and stores the message.
async function markSyncError(
  connectionId: string,
  message: string
): Promise<void> {
  await db.gbpConnection.update({
    where: { id: connectionId },
    data: { syncStatus: "ERROR", syncError: message },
  })
}

// ---------------------------------------------------------------------------
// Helper: resolve account name for a location path
// e.g. "accounts/123/locations/456" → "accounts/123"
// ---------------------------------------------------------------------------
function extractAccountName(locationId: string): string | null {
  const parts = locationId.split("/")
  if (parts.length >= 2 && parts[0] === "accounts") {
    return `${parts[0]}/${parts[1]}`
  }
  return null
}

// ---------------------------------------------------------------------------
// Helper: convert v4 location path to v1 resource name.
// v4 stores "accounts/{accountId}/locations/{locationId}".
// v1 APIs (mybusinessbusinessinformation, businessprofileperformance)
// expect "locations/{locationId}".
// ---------------------------------------------------------------------------
function toV1LocationName(locationId: string): string {
  const idx = locationId.indexOf("/locations/")
  return idx !== -1 ? locationId.slice(idx + 1) : locationId
}

// ---------------------------------------------------------------------------
// Resolve the full GBP location path "accounts/{id}/locations/{id}" for a
// given access token. Uses the current Account Management + Business
// Information v1 APIs (the old mybusiness v4 listing endpoints are deprecated).
// Returns null when no location can be found.
// ---------------------------------------------------------------------------
interface ResolveResult {
  locationId: string | null
  error: string
}

export async function resolveGbpLocationId(
  accessToken: string
): Promise<ResolveResult> {
  // Uses Account Management v1 + Business Information v1.
  // The old mybusiness.googleapis.com/v4 endpoint is fully deprecated (returns HTML 404).
  try {
    const accountsRes = await fetch(`${GBP_ACCOUNT_MGMT_URL}/accounts`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    if (!accountsRes.ok) {
      const body = await accountsRes.text()
      console.warn(`[gbp/sync] accounts list failed (${accountsRes.status}): ${body}`)

      if (accountsRes.status === 403) {
        return {
          locationId: null,
          error: `Access denied (403) from My Business Account Management API. ` +
            `Ensure the API is enabled in Google Cloud Console and the OAuth scope ` +
            `"business.manage" is granted.`,
        }
      }
      if (accountsRes.status === 401) {
        return {
          locationId: null,
          error: `Unauthorized (401): the access token is invalid or expired. ` +
            `Disconnect and reconnect GBP to obtain a fresh token.`,
        }
      }
      return {
        locationId: null,
        error: `Account Management API returned ${accountsRes.status}: ${body.slice(0, 400)}`,
      }
    }

    const accountsData = (await accountsRes.json()) as {
      accounts?: Array<{ name: string }>
    }
    const accountName = accountsData.accounts?.[0]?.name

    if (!accountName) {
      console.warn("[gbp/sync] accounts list returned empty — no GBP accounts on this Google account")
      return {
        locationId: null,
        error: "No Google Business accounts found for this Google account. " +
          "Sign in with the Google account that owns or manages the Hirerekrut Business Profile, " +
          "then reconnect.",
      }
    }

    const locsRes = await fetch(
      `${GBP_BUSINESS_INFO_URL}/${accountName}/locations?readMask=name&pageSize=1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )

    if (!locsRes.ok) {
      const body = await locsRes.text()
      console.warn(`[gbp/sync] locations list failed (${locsRes.status}): ${body}`)
      return {
        locationId: null,
        error: `Business Information API error (${locsRes.status}): ${body.slice(0, 400)}`,
      }
    }

    const locsData = (await locsRes.json()) as {
      locations?: Array<{ name: string }>
    }
    const locName = locsData.locations?.[0]?.name

    if (!locName) {
      return {
        locationId: null,
        error: `Account "${accountName}" has no verified Business Profile locations. ` +
          `Ensure the Hirerekrut listing is verified and not suspended in Google Business Profile.`,
      }
    }

    // locName is "locations/{id}"; combine with accountName for full path
    return { locationId: `${accountName}/${locName}`, error: "" }
  } catch (err) {
    console.warn("[gbp/sync] resolveGbpLocationId threw:", err)
    return { locationId: null, error: `Resolution error: ${String(err)}` }
  }
}

// ---------------------------------------------------------------------------
// syncBusinessInfo
// Fetches core GBP location data and updates business_profiles.
// ---------------------------------------------------------------------------
export async function syncBusinessInfo(businessId: string): Promise<void> {
  const connection = await db.gbpConnection.findUnique({
    where: { businessId },
  })
  if (!connection || connection.syncStatus === "DISCONNECTED") return

  let accessToken: string
  try {
    accessToken = await getValidAccessToken(connection)
  } catch (err) {
    await markSyncError(connection.id, String(err))
    return
  }

  const locationId = connection.gbpLocationId

  // If location ID is still "pending", try to resolve it using the new APIs
  let resolvedLocationId = locationId
  if (locationId === "pending") {
    const { locationId: resolved, error: resolveError } = await resolveGbpLocationId(accessToken)
    if (resolved) {
      resolvedLocationId = resolved
      await db.gbpConnection.update({
        where: { id: connection.id },
        data: { gbpLocationId: resolved },
      })
    } else {
      await markSyncError(connection.id, resolveError || "GBP location ID could not be resolved.")
      return
    }
  }

  // Cannot proceed without a real location ID
  if (resolvedLocationId === "pending") {
    await markSyncError(connection.id, "GBP location ID could not be resolved.")
    return
  }

  const readMask =
    "title,phoneNumbers,categories,storefrontAddress,websiteUri,regularHours,description"

  try {
    const infoRes = await fetch(
      `${GBP_BUSINESS_INFO_URL}/${toV1LocationName(resolvedLocationId)}?readMask=${encodeURIComponent(readMask)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )

    if (!infoRes.ok) {
      const body = await infoRes.text()
      await markSyncError(connection.id, `Business info fetch failed (${infoRes.status}): ${body}`)
      return
    }

    const location = (await infoRes.json()) as {
      title?: string
      phoneNumbers?: { primaryPhone?: string }
      categories?: { primaryCategory?: { displayName?: string } }
      storefrontAddress?: {
        addressLines?: string[]
        locality?: string
        regionCode?: string
        postalCode?: string
      }
      websiteUri?: string
      regularHours?: unknown
      description?: string
    }

    // Build address string from structured address
    const addrParts = [
      ...(location.storefrontAddress?.addressLines ?? []),
      location.storefrontAddress?.locality,
      location.storefrontAddress?.regionCode,
      location.storefrontAddress?.postalCode,
    ].filter(Boolean)
    const address = addrParts.length ? addrParts.join(", ") : undefined

    await db.businessProfile.update({
      where: { id: businessId },
      data: {
        ...(location.title !== undefined && { name: location.title }),
        ...(location.phoneNumbers?.primaryPhone !== undefined && {
          phone: location.phoneNumbers.primaryPhone,
        }),
        ...(location.categories?.primaryCategory?.displayName !== undefined && {
          category: location.categories.primaryCategory.displayName,
        }),
        ...(address !== undefined && { address }),
        ...(location.websiteUri !== undefined && { websiteUrl: location.websiteUri }),
        ...(location.description !== undefined && { description: location.description }),
        ...(location.regularHours !== undefined && {
          businessHours: location.regularHours as object,
        }),
      },
    })

    await db.gbpConnection.update({
      where: { id: connection.id },
      data: {
        syncStatus: "OK",
        syncError: null,
        lastSyncedAt: new Date(),
      },
    })

    // Compute and persist health score after each successful business info sync
    try {
      await persistHealthScore(businessId)
    } catch (err) {
      console.error(`[gbp/sync] persistHealthScore failed for ${businessId}:`, err)
    }
  } catch (err) {
    await markSyncError(connection.id, String(err))
  }
}

// ---------------------------------------------------------------------------
// syncReviews
// Fetches GBP reviews and upserts them into the reviews table.
// ---------------------------------------------------------------------------
export async function syncReviews(businessId: string): Promise<void> {
  const connection = await db.gbpConnection.findUnique({
    where: { businessId },
  })
  if (!connection || connection.syncStatus === "DISCONNECTED") return

  let accessToken: string
  try {
    accessToken = await getValidAccessToken(connection)
  } catch (err) {
    await markSyncError(connection.id, String(err))
    return
  }

  const locationId = connection.gbpLocationId
  if (locationId === "pending") return

  const accountName = extractAccountName(locationId)
  if (!accountName) return

  const reviewsUrl = `${GBP_ACCOUNTS_URL}/${accountName.split("/")[1]}/locations/${locationId.split("/").at(-1)}/reviews?pageSize=50&orderBy=updateTime+desc`

  try {
    const reviewsRes = await fetch(reviewsUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    if (!reviewsRes.ok) {
      const body = await reviewsRes.text()
      await markSyncError(connection.id, `Reviews fetch failed (${reviewsRes.status}): ${body}`)
      return
    }

    const reviewsData = (await reviewsRes.json()) as {
      reviews?: Array<{
        reviewId: string
        reviewer?: { displayName?: string }
        starRating?: string // ONE | TWO | THREE | FOUR | FIVE
        comment?: string
        createTime?: string
        reviewReply?: { comment?: string; updateTime?: string }
      }>
    }

    const starRatingMap: Record<string, number> = {
      ONE: 1,
      TWO: 2,
      THREE: 3,
      FOUR: 4,
      FIVE: 5,
    }

    const reviews = reviewsData.reviews ?? []

    for (const r of reviews) {
      const starRating = r.starRating ? (starRatingMap[r.starRating] ?? 0) : 0
      const reviewDate = r.createTime ? new Date(r.createTime) : new Date()
      const hasReply = Boolean(r.reviewReply?.comment)

      try {
        await db.review.upsert({
          where: { gbpReviewId: r.reviewId },
          create: {
            businessId,
            gbpReviewId: r.reviewId,
            reviewerName: r.reviewer?.displayName ?? null,
            starRating,
            reviewText: r.comment ?? null,
            reviewDate,
            replyText: r.reviewReply?.comment ?? null,
            replyDate: r.reviewReply?.updateTime
              ? new Date(r.reviewReply.updateTime)
              : null,
            replyStatus: hasReply ? "REPLIED" : "UNREPLIED",
          },
          update: {
            reviewerName: r.reviewer?.displayName ?? null,
            starRating,
            reviewText: r.comment ?? null,
            reviewDate,
            replyText: r.reviewReply?.comment ?? null,
            replyDate: r.reviewReply?.updateTime
              ? new Date(r.reviewReply.updateTime)
              : null,
            replyStatus: hasReply ? "REPLIED" : "UNREPLIED",
          },
        })
      } catch {
        // Skip failed individual review upserts — retain others
      }
    }

    await db.gbpConnection.update({
      where: { id: connection.id },
      data: { lastSyncedAt: new Date() },
    })
  } catch (err) {
    await markSyncError(connection.id, String(err))
  }
}

// ---------------------------------------------------------------------------
// syncPhotos
// Fetches GBP media items and stores photo metadata (URL, category, time)
// in the photos JSON column under the "items" / "count" keys.
// ---------------------------------------------------------------------------
export async function syncPhotos(businessId: string): Promise<void> {
  const connection = await db.gbpConnection.findUnique({
    where: { businessId },
  })
  if (!connection || connection.syncStatus === "DISCONNECTED") return

  let accessToken: string
  try {
    accessToken = await getValidAccessToken(connection)
  } catch (err) {
    await markSyncError(connection.id, String(err))
    return
  }

  const locationId = connection.gbpLocationId
  if (locationId === "pending") return

  const accountName = extractAccountName(locationId)
  if (!accountName) return

  const accountId = accountName.split("/")[1]
  const locationPartId = locationId.split("/").at(-1)
  const mediaUrl = `${GBP_ACCOUNTS_URL}/${accountId}/locations/${locationPartId}/media?pageSize=100`

  try {
    const mediaRes = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    if (!mediaRes.ok) {
      // Non-fatal — photo count stays at whatever it was before
      console.warn(
        `[gbp/sync] syncPhotos: media fetch failed (${mediaRes.status}) for ${businessId}`
      )
      return
    }

    const mediaData = (await mediaRes.json()) as {
      mediaItems?: Array<{
        name: string
        mediaFormat?: string
        locationAssociation?: { category?: string }
        googleUrl?: string
        thumbnailUrl?: string
        createTime?: string
      }>
    }

    const items = (mediaData.mediaItems ?? []).map((m) => ({
      name: m.name,
      category: m.locationAssociation?.category ?? "ADDITIONAL",
      url: m.googleUrl ?? null,
      thumbnailUrl: m.thumbnailUrl ?? null,
      format: m.mediaFormat ?? "PHOTO",
      createTime: m.createTime ?? null,
    }))

    await mergePhotosJson(businessId, {
      items,
      count: items.length,
      photosSyncedAt: new Date().toISOString(),
    })
  } catch (err) {
    console.error(`[gbp/sync] syncPhotos failed for ${businessId}:`, err)
  }
}

// ---------------------------------------------------------------------------
// syncInsights
// Fetches GBP performance metrics (searches, views) and stores them as
// structured data on the business profile for health-score computation.
// ---------------------------------------------------------------------------
export async function syncInsights(businessId: string): Promise<void> {
  const connection = await db.gbpConnection.findUnique({
    where: { businessId },
  })
  if (!connection || connection.syncStatus === "DISCONNECTED") return

  let accessToken: string
  try {
    accessToken = await getValidAccessToken(connection)
  } catch (err) {
    await markSyncError(connection.id, String(err))
    return
  }

  const locationId = connection.gbpLocationId
  if (locationId === "pending") return

  const endDate = new Date()
  const startDate = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000) // 28 days

  const formatDate = (d: Date) => ({
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
  })

  const dailyRange = {
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
  }

  const SEO_METRICS = [
    "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
    "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
    "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
    "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
    "WEBSITE_CLICKS",
    "CALL_CLICKS",
    "BUSINESS_DIRECTION_REQUESTS",
    "BUSINESS_BOOKINGS",
    "BUSINESS_CONVERSATIONS",
  ] as const

  try {
    // Fetch all metrics in parallel — each requires a separate API call
    const results = await Promise.allSettled(
      SEO_METRICS.map((dailyMetric) =>
        fetch(
          `${GBP_PERFORMANCE_URL}/${toV1LocationName(locationId)}:getDailyMetricsTimeSeries`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ dailyMetric, dailyRange }),
          }
        ).then((r) =>
          r.ok
            ? (r.json() as Promise<{
                timeSeries?: { datedValues?: Array<{ value?: string }> }
              }>)
            : null
        )
      )
    )

    const sumMetric = (idx: number): number => {
      const result = results[idx]
      if (result.status !== "fulfilled" || !result.value) return 0
      return (
        result.value.timeSeries?.datedValues?.reduce(
          (s, v) => s + parseInt(v.value ?? "0", 10),
          0
        ) ?? 0
      )
    }

    await mergePhotosJson(businessId, {
      _insights: {
        desktopSearchImpressions28d: sumMetric(0),
        mobileSearchImpressions28d:  sumMetric(1),
        desktopMapsImpressions28d:   sumMetric(2),
        mobileMapsImpressions28d:    sumMetric(3),
        websiteClicks28d:            sumMetric(4),
        callClicks28d:               sumMetric(5),
        directionRequests28d:        sumMetric(6),
        bookings28d:                 sumMetric(7),
        conversations28d:            sumMetric(8),
        insightsSyncedAt:            new Date().toISOString(),
      },
    })

    await db.gbpConnection.update({
      where: { id: connection.id },
      data: { lastSyncedAt: new Date() },
    })
  } catch (err) {
    // Insights are non-critical — log but don't mark connection as errored
    console.error(`[gbp/sync] syncInsights failed for ${businessId}:`, err)
  }
}
