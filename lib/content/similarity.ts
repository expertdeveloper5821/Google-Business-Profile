function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\w\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
  )
}

/**
 * Returns the fraction of tokens in `a` that also appear in `b`.
 * Used to enforce ≤70% overlap between a draft and its regeneration.
 */
export function tokenOverlapRatio(a: string, b: string): number {
  const tokensA = tokenize(a)
  const tokensB = tokenize(b)
  if (tokensA.size === 0) return 0
  let shared = 0
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++
  }
  return shared / tokensA.size
}

export const MAX_REGENERATION_OVERLAP = 0.7
