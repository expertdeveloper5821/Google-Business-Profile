const GRAPH_API = "https://graph.facebook.com/v19.0"

export interface SocialPublishResult {
  platformPostId: string
  publishedAt: Date
}

export class InstagramApiError extends Error {
  constructor(
    message: string,
    public readonly code?: number
  ) {
    super(message)
    this.name = "InstagramApiError"
  }
}

const CONTAINER_POLL_INTERVAL_MS = 3_000
const CONTAINER_MAX_POLLS = 10

/**
 * Publishes a text post to an Instagram Business account using the two-step
 * container-create → publish flow required by the Instagram Graph API.
 *
 * Step 1: Create a media container (status = IN_PROGRESS → FINISHED).
 * Step 2: Poll until container status is FINISHED.
 * Step 3: Publish the container.
 */
export async function publishInstagramPost(
  igUserId: string,
  accessToken: string,
  content: string
): Promise<SocialPublishResult> {
  // Step 1 — create media container
  const containerRes = await fetch(`${GRAPH_API}/${igUserId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      caption: content,
      media_type: "TEXT",
      access_token: accessToken,
    }),
  })

  const containerData = (await containerRes.json()) as {
    id?: string
    error?: { message: string; code: number }
  }

  if (!containerRes.ok || !containerData.id) {
    throw new InstagramApiError(
      containerData.error?.message ?? `Instagram API error ${containerRes.status}`,
      containerData.error?.code
    )
  }

  const containerId = containerData.id

  // Step 2 — poll until container is FINISHED (or error out)
  await pollContainerStatus(containerId, accessToken)

  // Step 3 — publish the container
  const publishRes = await fetch(`${GRAPH_API}/${igUserId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      creation_id: containerId,
      access_token: accessToken,
    }),
  })

  const publishData = (await publishRes.json()) as {
    id?: string
    error?: { message: string; code: number }
  }

  if (!publishRes.ok || !publishData.id) {
    throw new InstagramApiError(
      publishData.error?.message ?? `Instagram publish error ${publishRes.status}`,
      publishData.error?.code
    )
  }

  return { platformPostId: publishData.id, publishedAt: new Date() }
}

async function pollContainerStatus(
  containerId: string,
  accessToken: string
): Promise<void> {
  for (let attempt = 0; attempt < CONTAINER_MAX_POLLS; attempt++) {
    await delay(CONTAINER_POLL_INTERVAL_MS)

    const res = await fetch(
      `${GRAPH_API}/${containerId}?` +
        new URLSearchParams({
          fields: "status_code",
          access_token: accessToken,
        })
    )

    if (!res.ok) {
      throw new InstagramApiError(`Failed to poll container status: ${res.status}`)
    }

    const data = (await res.json()) as { status_code?: string }

    if (data.status_code === "FINISHED") return
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      throw new InstagramApiError(
        `Instagram container failed with status: ${data.status_code}`
      )
    }
    // IN_PROGRESS — keep polling
  }

  throw new InstagramApiError("Instagram container did not finish within timeout")
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
