import { describe, it, expect } from "vitest"
import * as fc from "fast-check"
import {
  computeHealthScore,
  type BusinessSnapshot,
} from "../health-score/compute"

// ---------------------------------------------------------------------------
// Arbitrary for BusinessSnapshot
// ---------------------------------------------------------------------------

const nonEmptyStringOrNull = fc.option(
  fc.string({ minLength: 1, maxLength: 100 }),
  { nil: null }
)

const businessHoursOrNull = fc.option(
  fc.record({ open: fc.string({ minLength: 1 }) }),
  { nil: null }
)

const snapshotArb: fc.Arbitrary<BusinessSnapshot> = fc.record({
  name: nonEmptyStringOrNull,
  address: nonEmptyStringOrNull,
  phone: nonEmptyStringOrNull,
  websiteUrl: nonEmptyStringOrNull,
  category: nonEmptyStringOrNull,
  description: nonEmptyStringOrNull,
  businessHours: businessHoursOrNull,
  photoCount: fc.nat({ max: 100 }),
  reviewCount: fc.nat({ max: 500 }),
  averageRating: fc.float({ min: 0, max: 5, noNaN: true }),
  recentPostCount: fc.nat({ max: 50 }),
  keywordCount: fc.nat({ max: 50 }),
  totalImpressions28d: fc.option(fc.nat({ max: 100_000 }), { nil: null }),
})

// ---------------------------------------------------------------------------
// Property 1 – Health Score Bounds
// For any valid BusinessSnapshot, score is an integer in [0, 100].
// Validates: Requirements 3.1, 3.2
// ---------------------------------------------------------------------------

describe("Property 1 – Health Score Bounds", () => {
  it("score is an integer in [0, 100] for any snapshot", () => {
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const { score } = computeHealthScore(snap)
        expect(Number.isInteger(score)).toBe(true)
        expect(score).toBeGreaterThanOrEqual(0)
        expect(score).toBeLessThanOrEqual(100)
      }),
      { numRuns: 100 }
    )
  })

  it("score is 0 when all fields are null/zero", () => {
    const emptySnap: BusinessSnapshot = {
      name: null,
      address: null,
      phone: null,
      websiteUrl: null,
      category: null,
      description: null,
      businessHours: null,
      photoCount: 0,
      reviewCount: 0,
      averageRating: 0,
      recentPostCount: 0,
      keywordCount: 0,
      totalImpressions28d: null,
    }
    expect(computeHealthScore(emptySnap).score).toBe(0)
  })

  it("score is 100 when all fields are fully populated", () => {
    const fullSnap: BusinessSnapshot = {
      name: "Acme Corp",
      address: "123 Main St",
      phone: "+15550001234",
      websiteUrl: "https://acme.com",
      category: "Plumber",
      description: "Best plumber in town",
      businessHours: { mon: "9-5", tue: "9-5" },
      photoCount: 10,
      reviewCount: 50,
      averageRating: 5,
      recentPostCount: 4,
      keywordCount: 3,
      totalImpressions28d: 1000,
    }
    expect(computeHealthScore(fullSnap).score).toBe(100)
  })

  it("individual sub-scores are within their max bounds", () => {
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const result = computeHealthScore(snap)
        expect(result.profileCompletenessScore).toBeGreaterThanOrEqual(0)
        expect(result.profileCompletenessScore).toBeLessThanOrEqual(25)
        expect(result.reviewScore).toBeGreaterThanOrEqual(0)
        expect(result.reviewScore).toBeLessThanOrEqual(25)
        expect(result.photoScore).toBeGreaterThanOrEqual(0)
        expect(result.photoScore).toBeLessThanOrEqual(15)
        expect(result.postFrequencyScore).toBeGreaterThanOrEqual(0)
        expect(result.postFrequencyScore).toBeLessThanOrEqual(15)
        expect(result.keywordPresenceScore).toBeGreaterThanOrEqual(0)
        expect(result.keywordPresenceScore).toBeLessThanOrEqual(10)
        expect(result.localSeoScore).toBeGreaterThanOrEqual(0)
        expect(result.localSeoScore).toBeLessThanOrEqual(10)
      }),
      { numRuns: 100 }
    )
  })

  it("returns at least 3 recommendations", () => {
    fc.assert(
      fc.property(snapshotArb, (snap) => {
        const { recommendations } = computeHealthScore(snap)
        expect(recommendations.length).toBeGreaterThanOrEqual(3)
      }),
      { numRuns: 100 }
    )
  })
})

// ---------------------------------------------------------------------------
// Property 2 – Health Score Factor Monotonicity
// For any snapshots A and B where every factor input in B >= A, score(B) >= score(A).
// Validates: Requirements 3.2
// ---------------------------------------------------------------------------

describe("Property 2 – Health Score Factor Monotonicity", () => {
  // Build a "dominating" snapshot B where all factor inputs >= A's inputs.
  // String presence: if A has a non-null value, B must also be non-null.
  // Numeric factors: B >= A.
  const monotonicPairArb = snapshotArb.chain((a) => {
    const nameB = a.name !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const addressB = a.address !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const phoneB = a.phone !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const websiteB = a.websiteUrl !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const categoryB = a.category !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const descriptionB = a.description !== null
      ? fc.string({ minLength: 1, maxLength: 100 })
      : nonEmptyStringOrNull
    const hoursB = a.businessHours !== null
      ? fc.record({ open: fc.string({ minLength: 1 }) })
      : businessHoursOrNull

    // averageRating(B) must be in [a.averageRating, 5]
    // fc.float needs min <= max, and both must be in [0, 5]
    const ratingMin = Math.min(Math.max(a.averageRating, 0), 5)
    const ratingB = fc.float({ min: ratingMin, max: 5, noNaN: true })

    return fc
      .record({
        name: nameB,
        address: addressB,
        phone: phoneB,
        websiteUrl: websiteB,
        category: categoryB,
        description: descriptionB,
        businessHours: hoursB,
        photoCount: fc.integer({ min: a.photoCount, max: a.photoCount + 20 }),
        reviewCount: fc.integer({ min: a.reviewCount, max: a.reviewCount + 50 }),
        averageRating: ratingB,
        recentPostCount: fc.integer({ min: a.recentPostCount, max: a.recentPostCount + 10 }),
        keywordCount: fc.integer({ min: a.keywordCount, max: a.keywordCount + 10 }),
        totalImpressions28d: fc.option(
          fc.integer({ min: Math.max(a.totalImpressions28d ?? 0, 0), max: 200_000 }),
          { nil: null }
        ),
      })
      .map((b) => [a, b] as [BusinessSnapshot, BusinessSnapshot])
  })

  it("score(B) >= score(A) when all factor inputs in B dominate A", () => {
    fc.assert(
      fc.property(monotonicPairArb, ([a, b]) => {
        const scoreA = computeHealthScore(a).score
        const scoreB = computeHealthScore(b).score
        expect(scoreB).toBeGreaterThanOrEqual(scoreA)
      }),
      { numRuns: 100 }
    )
  })

  it("score is non-decreasing as review count increases (isolated)", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 50 }),
        fc.integer({ min: 0, max: 50 }),
        (countA, delta) => {
          const base: BusinessSnapshot = {
            name: null, address: null, phone: null, websiteUrl: null,
            category: null, description: null, businessHours: null,
            photoCount: 0, reviewCount: countA, averageRating: 3,
            recentPostCount: 0, keywordCount: 0, totalImpressions28d: null,
          }
          const improved = { ...base, reviewCount: countA + delta }
          expect(computeHealthScore(improved).score).toBeGreaterThanOrEqual(
            computeHealthScore(base).score
          )
        }
      ),
      { numRuns: 100 }
    )
  })

  it("score is non-decreasing as keyword count increases (isolated)", () => {
    fc.assert(
      fc.property(fc.nat({ max: 5 }), fc.nat({ max: 5 }), (countA, delta) => {
        const base: BusinessSnapshot = {
          name: null, address: null, phone: null, websiteUrl: null,
          category: null, description: null, businessHours: null,
          photoCount: 0, reviewCount: 0, averageRating: 0,
          recentPostCount: 0, keywordCount: countA, totalImpressions28d: null,
        }
        const improved = { ...base, keywordCount: countA + delta }
        expect(computeHealthScore(improved).score).toBeGreaterThanOrEqual(
          computeHealthScore(base).score
        )
      }),
      { numRuns: 100 }
    )
  })
})
