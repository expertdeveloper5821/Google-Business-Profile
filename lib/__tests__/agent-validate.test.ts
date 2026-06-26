import { describe, it, expect } from "vitest"
import fc from "fast-check"
import { isReadyToSchedule, type ContentPiece } from "@/lib/agent/validate"

// ---------------------------------------------------------------------------
// Property 13: Agent Content Validity
// Requirements: 11.4
//
// isReadyToSchedule(piece) returns true iff:
//   - piece.title.trim() is non-empty
//   - piece.bodyText.trim() is non-empty
//   - piece.keywords.length >= 1
// All other combinations return false.
// ---------------------------------------------------------------------------

const nonEmptyString = fc
  .string({ minLength: 1 })
  .map((s) => s.trim())
  .filter((s) => s.length > 0)

const whitespaceOnly = fc
  .array(fc.constantFrom(" ", "\t", "\n", "\r"), { minLength: 0, maxLength: 10 })
  .map((chars) => chars.join(""))

describe("Property 13: Agent Content Validity", () => {
  it("returns true for any piece with non-empty title, non-empty bodyText, and ≥1 keyword", () => {
    fc.assert(
      fc.property(
        nonEmptyString,
        nonEmptyString,
        fc.array(fc.string(), { minLength: 1 }),
        (title, bodyText, keywords) => {
          const piece: ContentPiece = { title, bodyText, keywords }
          expect(isReadyToSchedule(piece)).toBe(true)
        }
      ),
      { numRuns: 300 }
    )
  })

  it("returns false when title is empty or whitespace-only", () => {
    fc.assert(
      fc.property(
        whitespaceOnly,
        nonEmptyString,
        fc.array(fc.string(), { minLength: 1 }),
        (title, bodyText, keywords) => {
          const piece: ContentPiece = { title, bodyText, keywords }
          expect(isReadyToSchedule(piece)).toBe(false)
        }
      ),
      { numRuns: 200 }
    )
  })

  it("returns false when bodyText is empty or whitespace-only", () => {
    fc.assert(
      fc.property(
        nonEmptyString,
        whitespaceOnly,
        fc.array(fc.string(), { minLength: 1 }),
        (title, bodyText, keywords) => {
          const piece: ContentPiece = { title, bodyText, keywords }
          expect(isReadyToSchedule(piece)).toBe(false)
        }
      ),
      { numRuns: 200 }
    )
  })

  it("returns false when keywords array is empty", () => {
    fc.assert(
      fc.property(nonEmptyString, nonEmptyString, (title, bodyText) => {
        const piece: ContentPiece = { title, bodyText, keywords: [] }
        expect(isReadyToSchedule(piece)).toBe(false)
      }),
      { numRuns: 200 }
    )
  })

  it("returns false for all combinations where any condition fails", () => {
    fc.assert(
      fc.property(
        fc.oneof(whitespaceOnly, nonEmptyString),
        fc.oneof(whitespaceOnly, nonEmptyString),
        fc.oneof(
          fc.constant([] as string[]),
          fc.array(fc.string(), { minLength: 1 })
        ),
        (title, bodyText, keywords) => {
          const piece: ContentPiece = { title, bodyText, keywords }
          const expected =
            title.trim() !== "" &&
            bodyText.trim() !== "" &&
            keywords.length >= 1
          expect(isReadyToSchedule(piece)).toBe(expected)
        }
      ),
      { numRuns: 500 }
    )
  })

  // Boundary cases
  it("single-character title, body, and one keyword → true", () => {
    expect(isReadyToSchedule({ title: "a", bodyText: "b", keywords: ["c"] })).toBe(true)
  })

  it("title with only spaces → false", () => {
    expect(isReadyToSchedule({ title: "   ", bodyText: "body", keywords: ["kw"] })).toBe(false)
  })

  it("empty title → false", () => {
    expect(isReadyToSchedule({ title: "", bodyText: "body", keywords: ["kw"] })).toBe(false)
  })

  it("empty bodyText → false", () => {
    expect(isReadyToSchedule({ title: "title", bodyText: "", keywords: ["kw"] })).toBe(false)
  })

  it("no keywords → false", () => {
    expect(isReadyToSchedule({ title: "title", bodyText: "body", keywords: [] })).toBe(false)
  })
})
