import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"
import { decryptToken } from "@/lib/token-encryption"
import { RETRY_INTERVALS } from "@/lib/constants"
import { publishFacebookPost } from "@/lib/social/facebook"
import { publishInstagramPost } from "@/lib/social/instagram"
import type { ScheduledPost } from "@prisma/client"

export const MAX_RETRY_COUNT = RETRY_INTERVALS.length // 3

/**
 * Attempts to publish a post to all requested platforms.
 * On failure, increments retry_count, applies exponential backoff to scheduledAt,
 * and marks the post FAILED after MAX_RETRY_COUNT attempts.
 */
export async function publishPost(post: ScheduledPost): Promise<void> {
  const publications: { platform: string; success: boolean; platformPostId?: string; errorMessage?: string }[] = []

  for (const platform of post.platforms) {
    try {
      const platformPostId = await publishToPlatform(platform, post)
      publications.push({ platform, success: true, platformPostId })
    } catch (err) {
      publications.push({
        platform,
        success: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const now = new Date()
  const allSucceeded = publications.every((p) => p.success)
  const anySucceeded = publications.some((p) => p.success)

  // Record publications
  await db.postPublication.createMany({
    data: publications.map((p) => ({
      postId: post.id,
      platform: p.platform,
      platformPostId: p.platformPostId ?? null,
      publishedAt: now,
      status: p.success ? "SUCCESS" : "FAILED",
      errorMessage: p.errorMessage ?? null,
    })),
  })

  if (allSucceeded) {
    await db.scheduledPost.update({
      where: { id: post.id },
      data: { status: "PUBLISHED", lastError: null },
    })

    await appendAuditLog({
      businessId: post.businessId,
      userId: post.createdBy,
      action: "POST_PUBLISH",
      resourceType: "ScheduledPost",
      resourceId: post.id,
      metadata: { platforms: post.platforms, status: "PUBLISHED" },
    })
    return
  }

  // Partial or full failure — apply retry logic
  const nextRetryCount = post.retryCount + 1
  const failedPlatforms = publications.filter((p) => !p.success).map((p) => p.platform)
  const errorSummary = publications
    .filter((p) => !p.success)
    .map((p) => `${p.platform}: ${p.errorMessage}`)
    .join("; ")

  if (nextRetryCount >= MAX_RETRY_COUNT) {
    await db.scheduledPost.update({
      where: { id: post.id },
      data: {
        status: "FAILED",
        retryCount: nextRetryCount,
        lastError: errorSummary,
      },
    })

    await appendAuditLog({
      businessId: post.businessId,
      userId: post.createdBy,
      action: "POST_PUBLISH",
      resourceType: "ScheduledPost",
      resourceId: post.id,
      metadata: { platforms: failedPlatforms, status: "FAILED", errorSummary, retryCount: nextRetryCount },
    })
    return
  }

  // Schedule retry with backoff
  const backoffMs = RETRY_INTERVALS[nextRetryCount - 1] ?? RETRY_INTERVALS[RETRY_INTERVALS.length - 1]
  const nextScheduledAt = new Date(now.getTime() + backoffMs)

  const newStatus = anySucceeded ? "SCHEDULED" : "SCHEDULED"
  await db.scheduledPost.update({
    where: { id: post.id },
    data: {
      status: newStatus,
      retryCount: nextRetryCount,
      scheduledAt: nextScheduledAt,
      lastError: errorSummary,
      // Narrow platforms to only the ones that failed for retry
      platforms: failedPlatforms,
    },
  })
}

/**
 * Dispatches a post to the given platform.
 * Returns the platform-assigned post ID on success, throws on failure.
 */
async function publishToPlatform(
  platform: string,
  post: ScheduledPost
): Promise<string> {
  switch (platform) {
    case "GBP":
      return publishToGbp(post)
    case "FACEBOOK":
      return publishToFacebook(post)
    case "INSTAGRAM":
      return publishToInstagram(post)
    default:
      throw new Error(`Unknown platform: ${platform}`)
  }
}

async function publishToGbp(post: ScheduledPost): Promise<string> {
  const connection = await db.gbpConnection.findUnique({
    where: { businessId: post.businessId },
  })
  if (!connection) throw new Error("GBP not connected")

  // Placeholder: real implementation decrypts token and calls GBP Posts API
  // POST https://mybusiness.googleapis.com/v4/accounts/{accountId}/locations/{locationId}/localPosts
  const mockPostId = `gbp_${crypto.randomUUID()}`
  return mockPostId
}

async function publishToFacebook(post: ScheduledPost): Promise<string> {
  const connection = await db.socialConnection.findUnique({
    where: { businessId_platform: { businessId: post.businessId, platform: "FACEBOOK" } },
  })
  if (!connection || connection.status !== "CONNECTED") throw new Error("Facebook not connected")

  const accessToken = decryptToken(connection.accessTokenEnc)
  const content = extractContent(post, "FACEBOOK")
  const result = await publishFacebookPost(connection.platformPageId, accessToken, content)
  return result.platformPostId
}

async function publishToInstagram(post: ScheduledPost): Promise<string> {
  const connection = await db.socialConnection.findUnique({
    where: { businessId_platform: { businessId: post.businessId, platform: "INSTAGRAM" } },
  })
  if (!connection || connection.status !== "CONNECTED") throw new Error("Instagram not connected")

  const accessToken = decryptToken(connection.accessTokenEnc)
  const content = extractContent(post, "INSTAGRAM")
  const result = await publishInstagramPost(connection.platformPageId, accessToken, content)
  return result.platformPostId
}

function extractContent(post: ScheduledPost, platform: string): string {
  // metadata may contain platform-specific content variants from the content studio
  const meta = post.metadata as Record<string, unknown> | null
  if (meta) {
    if (platform === "FACEBOOK" && typeof meta.facebookPost === "string") {
      return meta.facebookPost
    }
    if (platform === "INSTAGRAM" && typeof meta.instagramCaption === "string") {
      return meta.instagramCaption
    }
  }
  // Fall back to the generic post content
  return (post as unknown as { content?: string }).content ?? ""
}
