import { describe, it, expect } from "vitest"
import * as fc from "fast-check"

// ---------------------------------------------------------------------------
// Types matching the keyword_research JSONB schema
// ---------------------------------------------------------------------------

type KeywordType = "local" | "long-tail" | "gbp-specific" | "competitor" | "general"
type SearchIntent = "informational" | "navigational" | "transactional" | "local"

interface KeywordItem {
  keyword: string
  intent: SearchIntent
  difficulty: number
  volume: number
  type: KeywordType
}

// ---------------------------------------------------------------------------
// Coverage validator (mirrors what the UI and callback enforce)
// ---------------------------------------------------------------------------

function meetsMinimumCoverage(keywords: KeywordItem[]): boolean {
  const counts: Record<KeywordType, number> = {
    "local": 0,
    "long-tail": 0,
    "gbp-specific": 0,
    "competitor": 0,
    "general": 0,
  }
  for (const k of keywords) counts[k.type]++
  return (
    counts["local"] >= 3 &&
    counts["long-tail"] >= 3 &&
    counts["gbp-specific"] >= 3 &&
    counts["competitor"] >= 3
  )
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const intentArb = fc.constantFrom<SearchIntent>(
  "informational",
  "navigational",
  "transactional",
  "local"
)

const typeArb = fc.constantFrom<KeywordType>(
  "local",
  "long-tail",
  "gbp-specific",
  "competitor",
  "general"
)

const keywordItemArb: fc.Arbitrary<KeywordItem> = fc.record({
  keyword: fc.string({ minLength: 2, maxLength: 60 }),
  intent: intentArb,
  difficulty: fc.integer({ min: 0, max: 100 }),
  volume: fc.integer({ min: 0, max: 1_000_000 }),
  type: typeArb,
})

// Build an array of exactly 20+ items guaranteed to have ≥ 3 of each required type.
// Method: fix the first 12 items (3 × 4 required types), then append arbitrary extras.
const coveringArrayArb: fc.Arbitrary<KeywordItem[]> = fc
  .tuple(
    fc.array(keywordItemArb, { minLength: 0, maxLength: 80 }),
    fc.array(keywordItemArb, { minLength: 0, maxLength: 5 })
  )
  .map(([extras, tail]) => {
    const required: KeywordItem[] = [
      ...Array.from({ length: 3 }, (_, i) => ({
        keyword: `local-kw-${i}`,
        intent: "local" as SearchIntent,
        difficulty: 20,
        volume: 1000,
        type: "local" as KeywordType,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        keyword: `longtail-kw-${i}`,
        intent: "informational" as SearchIntent,
        difficulty: 15,
        volume: 500,
        type: "long-tail" as KeywordType,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        keyword: `gbp-kw-${i}`,
        intent: "navigational" as SearchIntent,
        difficulty: 25,
        volume: 800,
        type: "gbp-specific" as KeywordType,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        keyword: `competitor-kw-${i}`,
        intent: "transactional" as SearchIntent,
        difficulty: 40,
        volume: 2000,
        type: "competitor" as KeywordType,
      })),
    ]
    // Merge and cap at 100
    return [...required, ...extras, ...tail].slice(0, 100)
  })

// Build a failing array: at least 20 items but missing at least one category.
const insufficientArrayArb: fc.Arbitrary<KeywordItem[]> = fc
  .array(
    fc.record({
      keyword: fc.string({ minLength: 2, maxLength: 60 }),
      intent: intentArb,
      difficulty: fc.integer({ min: 0, max: 100 }),
      volume: fc.integer({ min: 0, max: 1_000_000 }),
      // Only 3 of the 4 required types — always missing "competitor"
      type: fc.constantFrom<KeywordType>("local", "long-tail", "gbp-specific", "general"),
    }),
    { minLength: 20, maxLength: 100 }
  )
  .filter(
    (arr) =>
      arr.filter((k) => k.type === "local").length >= 3 &&
      arr.filter((k) => k.type === "long-tail").length >= 3 &&
      arr.filter((k) => k.type === "gbp-specific").length >= 3
    // competitor count is always 0 → coverage check must fail
  )

// ---------------------------------------------------------------------------
// Property 9 — Keyword Research Minimum Coverage
// For any keyword results array of length ≥ 20, there are at least
// 3 local, 3 long-tail, 3 GBP-specific, and 3 competitor keywords.
// Validates: Requirements 8.1, 8.4
// ---------------------------------------------------------------------------

describe("Property 9 – Keyword Research Minimum Coverage", () => {
  it("meetsMinimumCoverage returns true for arrays with ≥ 3 of each required type", () => {
    fc.assert(
      fc.property(coveringArrayArb, (keywords) => {
        expect(meetsMinimumCoverage(keywords)).toBe(true)
      })
    )
  })

  it("meetsMinimumCoverage returns false when the competitor type is absent", () => {
    fc.assert(
      fc.property(insufficientArrayArb, (keywords) => {
        expect(meetsMinimumCoverage(keywords)).toBe(false)
      })
    )
  })

  it("meetsMinimumCoverage returns false for empty array", () => {
    expect(meetsMinimumCoverage([])).toBe(false)
  })

  it("meetsMinimumCoverage returns false for array shorter than min coverage threshold", () => {
    const twoOfEach: KeywordItem[] = [
      { keyword: "a", intent: "local", difficulty: 10, volume: 100, type: "local" },
      { keyword: "b", intent: "local", difficulty: 10, volume: 100, type: "local" },
      { keyword: "c", intent: "informational", difficulty: 10, volume: 100, type: "long-tail" },
      { keyword: "d", intent: "informational", difficulty: 10, volume: 100, type: "long-tail" },
      { keyword: "e", intent: "navigational", difficulty: 10, volume: 100, type: "gbp-specific" },
      { keyword: "f", intent: "navigational", difficulty: 10, volume: 100, type: "gbp-specific" },
      { keyword: "g", intent: "transactional", difficulty: 10, volume: 100, type: "competitor" },
      { keyword: "h", intent: "transactional", difficulty: 10, volume: 100, type: "competitor" },
    ]
    expect(meetsMinimumCoverage(twoOfEach)).toBe(false)
  })
})
