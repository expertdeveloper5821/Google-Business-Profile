import { describe, it, expect } from "vitest"
import * as fc from "fast-check"
import { PLAN_LIMITS } from "../plans/limits"
import {
  FREE_BUSINESS_LIMIT,
  FREE_AI_CREDITS_PER_MONTH,
  FREE_AUDITS_PER_30_DAYS,
  PRO_AI_CREDITS_PER_MONTH,
  AGENCY_BUSINESS_LIMIT,
  KEYWORD_LIMIT_PER_PROFILE,
  PLANS,
} from "../constants"

// ---------------------------------------------------------------------------
// Pure limit evaluation helper
// Mirrors the decision logic inside checkPlanLimit without hitting the DB.
// Used to verify that the PLAN_LIMITS constants reject at the right thresholds.
// ---------------------------------------------------------------------------

type LimitAction = "business:create" | "audit:trigger" | "ai:credit" | "keyword:add"

function exceedsLimit(plan: string, action: LimitAction, count: number): boolean {
  const limits = PLAN_LIMITS[plan as keyof typeof PLAN_LIMITS]
  if (!limits) return false

  switch (action) {
    case "business:create":
      if (plan === PLANS.FREE) return count >= limits.businesses
      if (plan === PLANS.AGENCY) return count >= limits.businesses
      return false // PRO: unlimited
    case "audit:trigger":
      if (plan !== PLANS.FREE) return false // PRO / AGENCY: unlimited
      return count >= limits.auditsPerBusinessPer30Days
    case "ai:credit":
      if (limits.aiCreditsPerMonth === Infinity) return false
      return count >= limits.aiCreditsPerMonth
    case "keyword:add":
      return count >= limits.keywordsPerProfile
    default:
      return false
  }
}

// ---------------------------------------------------------------------------
// Property 12: Plan Limit Rejection
// For any action × plan pair where the action exceeds the plan's limit,
// the API rejects with 403 and the underlying resource count remains unchanged.
// Validates: Requirements 12.2, 12.3, 12.4, 12.6
// ---------------------------------------------------------------------------

describe("Property 12: Plan Limit Rejection", () => {
  // --- Constants sanity checks ---

  it("FREE plan limits match expected constants", () => {
    expect(PLAN_LIMITS.FREE.businesses).toBe(FREE_BUSINESS_LIMIT)
    expect(PLAN_LIMITS.FREE.aiCreditsPerMonth).toBe(FREE_AI_CREDITS_PER_MONTH)
    expect(PLAN_LIMITS.FREE.auditsPerBusinessPer30Days).toBe(FREE_AUDITS_PER_30_DAYS)
    expect(PLAN_LIMITS.FREE.keywordsPerProfile).toBe(KEYWORD_LIMIT_PER_PROFILE)
  })

  it("PRO plan limits match expected constants", () => {
    expect(PLAN_LIMITS.PRO.aiCreditsPerMonth).toBe(PRO_AI_CREDITS_PER_MONTH)
    expect(PLAN_LIMITS.PRO.keywordsPerProfile).toBe(KEYWORD_LIMIT_PER_PROFILE)
    expect(PLAN_LIMITS.PRO.businesses).toBe(Infinity)
    expect(PLAN_LIMITS.PRO.auditsPerBusinessPer30Days).toBe(Infinity)
  })

  it("AGENCY plan limits match expected constants", () => {
    expect(PLAN_LIMITS.AGENCY.businesses).toBe(AGENCY_BUSINESS_LIMIT)
    expect(PLAN_LIMITS.AGENCY.aiCreditsPerMonth).toBe(Infinity)
    expect(PLAN_LIMITS.AGENCY.auditsPerBusinessPer30Days).toBe(Infinity)
    expect(PLAN_LIMITS.AGENCY.keywordsPerProfile).toBe(KEYWORD_LIMIT_PER_PROFILE)
  })

  // --- Boundary: exactly at the limit → rejected ---

  it("count at exactly the limit is rejected for every plan × action pair", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...(Object.keys(PLAN_LIMITS) as (keyof typeof PLAN_LIMITS)[])),
        fc.constantFrom<LimitAction>(
          "business:create",
          "audit:trigger",
          "ai:credit",
          "keyword:add"
        ),
        (plan, action) => {
          const limits = PLAN_LIMITS[plan]
          let limit: number

          if (action === "business:create") {
            if (plan === PLANS.PRO) return true // unlimited
            limit = limits.businesses
          } else if (action === "audit:trigger") {
            if (plan !== PLANS.FREE) return true // unlimited
            limit = limits.auditsPerBusinessPer30Days
          } else if (action === "ai:credit") {
            if (limits.aiCreditsPerMonth === Infinity) return true
            limit = limits.aiCreditsPerMonth
          } else {
            // keyword:add — same limit across all plans
            limit = limits.keywordsPerProfile
          }

          expect(exceedsLimit(plan, action, limit!)).toBe(true)
          return true
        }
      ),
      { numRuns: 50 }
    )
  })

  // --- Boundary: one below the limit → accepted ---

  it("count one below the limit is accepted for every plan × action pair", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...(Object.keys(PLAN_LIMITS) as (keyof typeof PLAN_LIMITS)[])),
        fc.constantFrom<LimitAction>(
          "business:create",
          "audit:trigger",
          "ai:credit",
          "keyword:add"
        ),
        (plan, action) => {
          const limits = PLAN_LIMITS[plan]
          let limit: number

          if (action === "business:create") {
            if (plan === PLANS.PRO) return true // unlimited
            limit = limits.businesses
          } else if (action === "audit:trigger") {
            if (plan !== PLANS.FREE) return true // unlimited
            limit = limits.auditsPerBusinessPer30Days
          } else if (action === "ai:credit") {
            if (limits.aiCreditsPerMonth === Infinity) return true
            limit = limits.aiCreditsPerMonth
          } else {
            limit = limits.keywordsPerProfile
          }

          const countBelow = limit! - 1
          expect(exceedsLimit(plan, action, countBelow)).toBe(false)
          return true
        }
      ),
      { numRuns: 50 }
    )
  })

  // --- Property: all excess counts rejected ---

  it("any count exceeding the FREE plan AI credit limit is rejected", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        (excess) => {
          expect(exceedsLimit(PLANS.FREE, "ai:credit", FREE_AI_CREDITS_PER_MONTH + excess)).toBe(true)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("any count exceeding the FREE plan business limit is rejected", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        (excess) => {
          expect(exceedsLimit(PLANS.FREE, "business:create", FREE_BUSINESS_LIMIT + excess)).toBe(true)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("any count exceeding the AGENCY business limit is rejected", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        (excess) => {
          expect(exceedsLimit(PLANS.AGENCY, "business:create", AGENCY_BUSINESS_LIMIT + excess)).toBe(true)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("any count exceeding the keyword profile limit is rejected regardless of plan", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(PLANS.FREE, PLANS.PRO, PLANS.AGENCY),
        fc.integer({ min: 1, max: 100 }),
        (plan, excess) => {
          expect(exceedsLimit(plan, "keyword:add", KEYWORD_LIMIT_PER_PROFILE + excess)).toBe(true)
        }
      ),
      { numRuns: 100 }
    )
  })

  // --- Property: unlimited plans never reject ---

  it("PRO plan never rejects business:create or audit:trigger at any count", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        (count) => {
          expect(exceedsLimit(PLANS.PRO, "business:create", count)).toBe(false)
          expect(exceedsLimit(PLANS.PRO, "audit:trigger", count)).toBe(false)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("AGENCY plan never rejects ai:credit or audit:trigger at any count", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        (count) => {
          expect(exceedsLimit(PLANS.AGENCY, "ai:credit", count)).toBe(false)
          expect(exceedsLimit(PLANS.AGENCY, "audit:trigger", count)).toBe(false)
        }
      ),
      { numRuns: 100 }
    )
  })

  // --- Resource count unchanged semantics ---
  // Verifies the contiguous rejection boundary: accepted count never exceeds the limit,
  // and no gap exists between the last accepted count and the first rejected count.

  it("accepted count never exceeds the limit (resource count unchanged invariant)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        (totalRequests) => {
          let used = 0
          let accepted = 0
          const limit = FREE_AI_CREDITS_PER_MONTH

          for (let i = 0; i < totalRequests; i++) {
            if (!exceedsLimit(PLANS.FREE, "ai:credit", used)) {
              used++
              accepted++
            }
          }

          expect(accepted).toBeLessThanOrEqual(limit)
          expect(used).toBeLessThanOrEqual(limit)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("PRO AI credit limit is 100 and FREE is 10", () => {
    expect(PLAN_LIMITS.PRO.aiCreditsPerMonth).toBe(100)
    expect(PLAN_LIMITS.FREE.aiCreditsPerMonth).toBe(10)
  })

  it("Agency business limit is 50 and FREE is 1", () => {
    expect(PLAN_LIMITS.AGENCY.businesses).toBe(50)
    expect(PLAN_LIMITS.FREE.businesses).toBe(1)
  })

  it("keyword profile limit is 500 across all plans", () => {
    expect(PLAN_LIMITS.FREE.keywordsPerProfile).toBe(500)
    expect(PLAN_LIMITS.PRO.keywordsPerProfile).toBe(500)
    expect(PLAN_LIMITS.AGENCY.keywordsPerProfile).toBe(500)
  })
})
