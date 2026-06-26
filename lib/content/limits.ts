export const CONTENT_CHAR_LIMITS = {
  gbpPost: 1500,
  facebookPost: 63206,
  instagramCaption: 2200,
  cta: 150,
} as const

export type ContentField = keyof typeof CONTENT_CHAR_LIMITS

export interface GeneratedContent {
  gbpPost: string
  facebookPost: string
  instagramCaption: string
  hashtags: string[]
  cta: string
}

export interface CharLimitViolation {
  field: ContentField
  length: number
  limit: number
}

export function validateContentLimits(content: Partial<GeneratedContent>): CharLimitViolation[] {
  const violations: CharLimitViolation[] = []
  const fields = Object.keys(CONTENT_CHAR_LIMITS) as ContentField[]
  for (const field of fields) {
    const value = content[field]
    if (typeof value === "string" && value.length > CONTENT_CHAR_LIMITS[field]) {
      violations.push({ field, length: value.length, limit: CONTENT_CHAR_LIMITS[field] })
    }
  }
  return violations
}

export function truncateToLimit(text: string, field: ContentField): string {
  const limit = CONTENT_CHAR_LIMITS[field]
  return text.length <= limit ? text : text.slice(0, limit)
}
