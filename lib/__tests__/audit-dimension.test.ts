import { describe, it, expect } from "vitest"
import * as fc from "fast-check"
import { classifyDimension } from "../audit/classify"

// ---------------------------------------------------------------------------
// Property 14 – Audit Report Dimension Completeness
// For any audit result where availableDataPoints >= 2, classifyDimension must
// return status "OK" and a score in [0, 100], never "Insufficient Data".
// Validates: Requirements 4.2, 4.8
// ---------------------------------------------------------------------------

describe("Property 14: Audit Report Dimension Completeness", () => {
  it("dimensions with availableDataPoints >= 2 and a non-null score are classified OK with score in [0, 100]", () => {
    fc.assert(
      fc.property(
        fc.float({ min: 0, max: 100, noNaN: true }),
        fc.integer({ min: 2, max: 500 }),
        (rawScore, dataPoints) => {
          const result = classifyDimension({ score: rawScore, availableDataPoints: dataPoints })
          expect(result.status).toBe("OK")
          expect(result.score).not.toBeNull()
          expect(result.score!).toBeGreaterThanOrEqual(0)
          expect(result.score!).toBeLessThanOrEqual(100)
          expect(result.score!).toBe(Math.round(result.score!)) // integer
        }
      ),
      { numRuns: 100 }
    )
  })

  it("dimensions with score null are classified Insufficient Data regardless of data point count", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        (dataPoints) => {
          const result = classifyDimension({ score: null, availableDataPoints: dataPoints })
          expect(result.status).toBe("Insufficient Data")
          expect(result.score).toBeNull()
        }
      ),
      { numRuns: 100 }
    )
  })

  it("dimensions with availableDataPoints < 2 are classified Insufficient Data regardless of score", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(null as number | null),
          fc.float({ min: 0, max: 100, noNaN: true })
        ),
        fc.integer({ min: 0, max: 1 }),
        (score, dataPoints) => {
          const result = classifyDimension({ score, availableDataPoints: dataPoints })
          expect(result.status).toBe("Insufficient Data")
          expect(result.score).toBeNull()
        }
      ),
      { numRuns: 100 }
    )
  })

  it("score is clamped to [0, 100] even when raw input is outside that range", () => {
    fc.assert(
      fc.property(
        fc.float({ noNaN: true }),
        fc.integer({ min: 2, max: 500 }),
        (rawScore, dataPoints) => {
          const result = classifyDimension({ score: rawScore, availableDataPoints: dataPoints })
          if (result.status === "OK" && result.score !== null) {
            expect(result.score).toBeGreaterThanOrEqual(0)
            expect(result.score).toBeLessThanOrEqual(100)
          }
        }
      ),
      { numRuns: 100 }
    )
  })
})
