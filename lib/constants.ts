/**
 * Application-wide constants for the GBP AI Growth Platform.
 * Import from this file instead of hard-coding values throughout the codebase.
 */

// ---------------------------------------------------------------------------
// Subscription plan names
// ---------------------------------------------------------------------------
export const PLANS = {
  FREE: "FREE",
  PRO: "PRO",
  AGENCY: "AGENCY",
} as const;

export type Plan = (typeof PLANS)[keyof typeof PLANS];

// ---------------------------------------------------------------------------
// User role names
// ---------------------------------------------------------------------------
export const ROLES = {
  BUSINESS_OWNER: "BUSINESS_OWNER",
  AGENCY: "AGENCY",
  ADMIN: "ADMIN",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

// ---------------------------------------------------------------------------
// Plan limits
// ---------------------------------------------------------------------------

/** Free plan: maximum number of connected businesses. */
export const FREE_BUSINESS_LIMIT = 1;

/** Free plan: maximum AI credits per calendar month. */
export const FREE_AI_CREDITS_PER_MONTH = 10;

/** Free plan: maximum audits per 30-day rolling window per business. */
export const FREE_AUDITS_PER_30_DAYS = 1;

/** Pro plan: maximum AI credits per calendar month. */
export const PRO_AI_CREDITS_PER_MONTH = 100;

/** Agency plan: maximum number of connected client businesses. */
export const AGENCY_BUSINESS_LIMIT = 50;

/** Agency plan: maximum team members per agency account. */
export const AGENCY_TEAM_MEMBERS_LIMIT = 10;

/** Maximum keywords that can be saved per business profile. */
export const KEYWORD_LIMIT_PER_PROFILE = 500;

// ---------------------------------------------------------------------------
// Retry intervals for scheduled post publishing (exponential backoff)
// Values are in milliseconds: 30s, 60s, 120s
// ---------------------------------------------------------------------------
export const RETRY_INTERVALS = [30_000, 60_000, 120_000] as const;
