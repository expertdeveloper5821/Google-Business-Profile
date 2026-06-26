// Classifies a single audit dimension based on the number of available data points.
// A dimension needs at least 2 data points to produce a valid score; fewer means
// the result is inconclusive and must be marked "Insufficient Data".

export interface DimensionInput {
  score: number | null
  availableDataPoints: number
}

export interface ClassifiedDimension {
  score: number | null
  availableDataPoints: number
  status: "OK" | "Insufficient Data"
}

export function classifyDimension(input: DimensionInput): ClassifiedDimension {
  if (input.availableDataPoints < 2 || input.score === null) {
    return {
      score: null,
      availableDataPoints: input.availableDataPoints,
      status: "Insufficient Data",
    }
  }
  return {
    score: Math.max(0, Math.min(100, Math.round(input.score))),
    availableDataPoints: input.availableDataPoints,
    status: "OK",
  }
}
