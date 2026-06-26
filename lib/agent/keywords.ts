export interface KeywordItem {
  keyword: string
  intent?: string
  difficulty: number
  volume: number
  type?: string
}

export type OpportunityReason = "high-volume" | "low-difficulty" | "both"

export interface KeywordRecommendation extends KeywordItem {
  reason: OpportunityReason
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

// Filters newKeywords for high-opportunity items relative to the combined pool
// of new and saved keywords. A keyword is an opportunity if:
//   volume  >= medianVolume  * 1.20  (higher volume than typical)
//   difficulty <= medianDifficulty * 0.85  (easier to rank than typical)
export function identifyOpportunities(
  newKeywords: KeywordItem[],
  savedKeywords: KeywordItem[]
): KeywordRecommendation[] {
  const all = [...newKeywords, ...savedKeywords]
  if (all.length === 0) return []

  const medianVolume = median(all.map((k) => k.volume))
  const medianDifficulty = median(all.map((k) => k.difficulty))

  const volThreshold = medianVolume * 1.2
  const diffThreshold = medianDifficulty * 0.85

  const result: KeywordRecommendation[] = []
  for (const kw of newKeywords) {
    const highVolume = kw.volume >= volThreshold
    const lowDifficulty = kw.difficulty <= diffThreshold
    if (!highVolume && !lowDifficulty) continue
    result.push({
      ...kw,
      reason: highVolume && lowDifficulty ? "both" : highVolume ? "high-volume" : "low-difficulty",
    })
  }
  return result
}
