export const SCHEDULE_MIN_LEAD_MS = 5 * 60 * 1000        // 5 minutes
export const SCHEDULE_MAX_LEAD_MS = 365 * 24 * 60 * 60 * 1000 // 1 year

export type ScheduleValidationError =
  | { code: "TOO_SOON"; message: string }
  | { code: "TOO_FAR"; message: string }

/**
 * Pure validation of a scheduledAt value relative to a reference "now".
 * Returns null if valid, or a typed error if the value is out of range.
 */
export function validateScheduledAt(
  scheduledAt: Date,
  now: Date
): ScheduleValidationError | null {
  const delta = scheduledAt.getTime() - now.getTime()
  if (delta < SCHEDULE_MIN_LEAD_MS) {
    return {
      code: "TOO_SOON",
      message: "scheduledAt must be at least 5 minutes in the future.",
    }
  }
  if (delta > SCHEDULE_MAX_LEAD_MS) {
    return {
      code: "TOO_FAR",
      message: "scheduledAt must be within 1 year from now.",
    }
  }
  return null
}
