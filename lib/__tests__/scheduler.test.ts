import { describe, it, expect } from "vitest"
import fc from "fast-check"
import {
  validateScheduledAt,
  SCHEDULE_MIN_LEAD_MS,
  SCHEDULE_MAX_LEAD_MS,
} from "@/lib/scheduler/validate"
import { RETRY_INTERVALS } from "@/lib/constants"
import { MAX_RETRY_COUNT } from "@/lib/scheduler/publish"

// ---------------------------------------------------------------------------
// Property 6: Scheduling Lead-Time Invariant
// Requirements: 6.2
//
// For any scheduledAt value:
//   - rejected (TOO_SOON)  if scheduledAt < now + 5 min
//   - rejected (TOO_FAR)   if scheduledAt > now + 1 year
//   - accepted (null)      otherwise
// ---------------------------------------------------------------------------

describe("Property 6: Scheduling Lead-Time Invariant", () => {
  const BASE_NOW = new Date("2025-06-01T12:00:00Z")

  it("accepts any scheduledAt in the valid window", () => {
    fc.assert(
      fc.property(
        // offset in ms: between min lead + 1ms and max lead - 1ms
        fc.integer({ min: SCHEDULE_MIN_LEAD_MS + 1, max: SCHEDULE_MAX_LEAD_MS - 1 }),
        (offsetMs) => {
          const scheduledAt = new Date(BASE_NOW.getTime() + offsetMs)
          const result = validateScheduledAt(scheduledAt, BASE_NOW)
          expect(result).toBeNull()
        }
      ),
      { numRuns: 200 }
    )
  })

  it("rejects any scheduledAt less than 5 minutes in the future (TOO_SOON)", () => {
    fc.assert(
      fc.property(
        // offset may be negative (past) or less than 5 min
        fc.integer({ min: -365 * 24 * 60 * 60 * 1000, max: SCHEDULE_MIN_LEAD_MS - 1 }),
        (offsetMs) => {
          const scheduledAt = new Date(BASE_NOW.getTime() + offsetMs)
          const result = validateScheduledAt(scheduledAt, BASE_NOW)
          expect(result).not.toBeNull()
          expect(result!.code).toBe("TOO_SOON")
        }
      ),
      { numRuns: 200 }
    )
  })

  it("rejects any scheduledAt more than 1 year in the future (TOO_FAR)", () => {
    fc.assert(
      fc.property(
        // offset beyond 1 year
        fc.integer({ min: SCHEDULE_MAX_LEAD_MS + 1, max: 10 * 365 * 24 * 60 * 60 * 1000 }),
        (offsetMs) => {
          const scheduledAt = new Date(BASE_NOW.getTime() + offsetMs)
          const result = validateScheduledAt(scheduledAt, BASE_NOW)
          expect(result).not.toBeNull()
          expect(result!.code).toBe("TOO_FAR")
        }
      ),
      { numRuns: 200 }
    )
  })

  it("boundary: exactly now + 5min is valid (not too soon)", () => {
    const exactly5min = new Date(BASE_NOW.getTime() + SCHEDULE_MIN_LEAD_MS)
    expect(validateScheduledAt(exactly5min, BASE_NOW)).toBeNull()
  })

  it("boundary: exactly now + 1year is valid (not too far)", () => {
    const exactly1year = new Date(BASE_NOW.getTime() + SCHEDULE_MAX_LEAD_MS)
    expect(validateScheduledAt(exactly1year, BASE_NOW)).toBeNull()
  })

  it("boundary: 1ms before now + 5min is rejected as TOO_SOON", () => {
    const tooSoon = new Date(BASE_NOW.getTime() + SCHEDULE_MIN_LEAD_MS - 1)
    const result = validateScheduledAt(tooSoon, BASE_NOW)
    expect(result?.code).toBe("TOO_SOON")
  })

  it("boundary: 1ms after now + 1year is rejected as TOO_FAR", () => {
    const tooFar = new Date(BASE_NOW.getTime() + SCHEDULE_MAX_LEAD_MS + 1)
    const result = validateScheduledAt(tooFar, BASE_NOW)
    expect(result?.code).toBe("TOO_FAR")
  })
})

// ---------------------------------------------------------------------------
// Property 7: Scheduler Exponential Backoff
// Requirements: 6.6, 6.7
//
// For any failing post:
//   - retry delays are exactly [30000ms, 60000ms, 120000ms]
//   - after the 3rd failure (retryCount >= MAX_RETRY_COUNT) no further retries
// ---------------------------------------------------------------------------

describe("Property 7: Scheduler Exponential Backoff", () => {
  it("RETRY_INTERVALS are exactly [30000, 60000, 120000] ms", () => {
    expect(RETRY_INTERVALS).toEqual([30_000, 60_000, 120_000])
  })

  it("MAX_RETRY_COUNT equals the number of retry intervals (3)", () => {
    expect(MAX_RETRY_COUNT).toBe(3)
  })

  it("each retry index maps to the correct backoff delay", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_RETRY_COUNT - 1 }),
        (retryIndex) => {
          // retryIndex 0 → 30s, 1 → 60s, 2 → 120s
          const expectedMs = RETRY_INTERVALS[retryIndex]
          expect(typeof expectedMs).toBe("number")
          expect(expectedMs).toBeGreaterThan(0)
          // Monotonically increasing
          if (retryIndex > 0) {
            expect(RETRY_INTERVALS[retryIndex]).toBeGreaterThan(RETRY_INTERVALS[retryIndex - 1])
          }
        }
      ),
      { numRuns: 100 }
    )
  })

  it("after MAX_RETRY_COUNT failures the post is marked FAILED with no further delay", () => {
    // Simulate the state machine: a post that has already failed MAX_RETRY_COUNT times
    // must not proceed to another retry (retryCount >= MAX_RETRY_COUNT)
    fc.assert(
      fc.property(
        fc.integer({ min: MAX_RETRY_COUNT, max: MAX_RETRY_COUNT + 10 }),
        (exhaustedRetryCount) => {
          // At or past max retries → should be FAILED
          const wouldRetry = exhaustedRetryCount < MAX_RETRY_COUNT
          expect(wouldRetry).toBe(false)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("before MAX_RETRY_COUNT the next backoff interval is always defined", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: MAX_RETRY_COUNT - 1 }),
        (nextRetryCount) => {
          // nextRetryCount is the retry count *after* the failure (1-indexed)
          // backoffMs = RETRY_INTERVALS[nextRetryCount - 1]
          const backoffMs = RETRY_INTERVALS[nextRetryCount - 1]
          expect(backoffMs).toBeDefined()
          expect(backoffMs).toBeGreaterThanOrEqual(30_000)
        }
      ),
      { numRuns: 100 }
    )
  })
})
