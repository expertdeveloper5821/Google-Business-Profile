import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  publishFacebookPost,
  FacebookApiError,
  type SocialPublishResult,
} from "@/lib/social/facebook"
import {
  publishInstagramPost,
  InstagramApiError,
} from "@/lib/social/instagram"

// ---------------------------------------------------------------------------
// Checkpoint 15 — Integration Modules: Social Publish Response Shape
//
// Confirms that publishFacebookPost and publishInstagramPost return a
// correctly shaped SocialPublishResult { platformPostId: string, publishedAt: Date }
// and throw typed errors on API failure.
// ---------------------------------------------------------------------------

const mockFetch = vi.fn()

beforeEach(() => {
  mockFetch.mockReset()
  vi.stubGlobal("fetch", mockFetch)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// Facebook
// ---------------------------------------------------------------------------

describe("publishFacebookPost — response shape", () => {
  it("returns SocialPublishResult with string platformPostId and Date publishedAt on success", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "page_123_post_456" }),
    })

    const result: SocialPublishResult = await publishFacebookPost(
      "page_123",
      "access-token-abc",
      "Hello from GBP!"
    )

    expect(result).toHaveProperty("platformPostId")
    expect(result).toHaveProperty("publishedAt")
    expect(typeof result.platformPostId).toBe("string")
    expect(result.platformPostId).toBe("page_123_post_456")
    expect(result.publishedAt).toBeInstanceOf(Date)
  })

  it("calls the correct Graph API endpoint", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "p_1" }),
    })

    await publishFacebookPost("myPage", "tok", "content")

    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/myPage/feed")
    expect(opts.method).toBe("POST")
  })

  it("throws FacebookApiError when API returns an error object", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: "Invalid token", code: 190, error_subcode: 460 },
      }),
    })

    await expect(
      publishFacebookPost("page_123", "bad-token", "post")
    ).rejects.toThrow(FacebookApiError)
  })

  it("FacebookApiError carries code and subcode from the API response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: "Token expired", code: 190, error_subcode: 463 },
      }),
    })

    let caught: FacebookApiError | null = null
    try {
      await publishFacebookPost("page", "tok", "msg")
    } catch (err) {
      caught = err as FacebookApiError
    }

    expect(caught).toBeInstanceOf(FacebookApiError)
    expect(caught!.code).toBe(190)
    expect(caught!.subcode).toBe(463)
  })

  it("throws FacebookApiError when response is ok but id is missing", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    })

    await expect(
      publishFacebookPost("page", "tok", "msg")
    ).rejects.toThrow(FacebookApiError)
  })
})

// ---------------------------------------------------------------------------
// Instagram
// ---------------------------------------------------------------------------

describe("publishInstagramPost — response shape", () => {
  function setupSuccessFlow(containerId = "container_789", postId = "ig_post_999") {
    // Step 1: create container
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: containerId }),
    })
    // Step 2: poll → FINISHED
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status_code: "FINISHED" }),
    })
    // Step 3: publish
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: postId }),
    })
  }

  it("returns SocialPublishResult with string platformPostId and Date publishedAt on success", async () => {
    setupSuccessFlow()

    const promise = publishInstagramPost("ig_user_1", "access-token", "Caption text")
    await vi.runAllTimersAsync()
    const result: SocialPublishResult = await promise

    expect(result).toHaveProperty("platformPostId")
    expect(result).toHaveProperty("publishedAt")
    expect(typeof result.platformPostId).toBe("string")
    expect(result.platformPostId).toBe("ig_post_999")
    expect(result.publishedAt).toBeInstanceOf(Date)
  })

  it("creates container with correct endpoint and caption field", async () => {
    setupSuccessFlow()

    const promise = publishInstagramPost("ig_user_42", "tok", "My caption")
    await vi.runAllTimersAsync()
    await promise

    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/ig_user_42/media")
    expect(opts.method).toBe("POST")
    const body = JSON.parse(opts.body as string)
    expect(body.caption).toBe("My caption")
  })

  it("publishes container to media_publish endpoint with creation_id", async () => {
    setupSuccessFlow("c_XYZ")

    const promise = publishInstagramPost("ig_user_42", "tok", "caption")
    await vi.runAllTimersAsync()
    await promise

    // Third fetch call (index 2) is the publish step
    const [url, opts] = mockFetch.mock.calls[2] as [string, RequestInit]
    expect(url).toContain("/ig_user_42/media_publish")
    const body = JSON.parse(opts.body as string)
    expect(body.creation_id).toBe("c_XYZ")
  })

  it("throws InstagramApiError when container creation fails", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: { message: "Invalid IG user", code: 100 },
      }),
    })

    // Attach rejection handler BEFORE advancing timers to avoid unhandled rejection
    const rejectAssertion = expect(
      publishInstagramPost("bad_user", "tok", "caption")
    ).rejects.toThrow(InstagramApiError)

    await vi.runAllTimersAsync()
    await rejectAssertion
  })

  it("throws InstagramApiError when container status is ERROR", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "c_1" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "ERROR" }) })

    const rejectAssertion = expect(
      publishInstagramPost("ig_user", "tok", "caption")
    ).rejects.toThrow(InstagramApiError)

    await vi.runAllTimersAsync()
    await rejectAssertion
  })

  it("throws InstagramApiError when publish step returns no id", async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "c_1" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status_code: "FINISHED" }) })
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })

    const rejectAssertion = expect(
      publishInstagramPost("ig_user", "tok", "caption")
    ).rejects.toThrow(InstagramApiError)

    await vi.runAllTimersAsync()
    await rejectAssertion
  })
})
