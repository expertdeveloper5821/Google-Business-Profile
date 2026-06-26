import { db } from "@/lib/db"
import {
  FREE_BUSINESS_LIMIT,
  FREE_AI_CREDITS_PER_MONTH,
  FREE_AUDITS_PER_30_DAYS,
  PRO_AI_CREDITS_PER_MONTH,
  AGENCY_BUSINESS_LIMIT,
  KEYWORD_LIMIT_PER_PROFILE,
  PLANS,
} from "@/lib/constants"

export const PLAN_LIMITS = {
  [PLANS.FREE]: {
    businesses: FREE_BUSINESS_LIMIT,
    aiCreditsPerMonth: FREE_AI_CREDITS_PER_MONTH,
    auditsPerBusinessPer30Days: FREE_AUDITS_PER_30_DAYS,
    keywordsPerProfile: KEYWORD_LIMIT_PER_PROFILE,
  },
  [PLANS.PRO]: {
    businesses: Infinity,
    aiCreditsPerMonth: PRO_AI_CREDITS_PER_MONTH,
    auditsPerBusinessPer30Days: Infinity,
    keywordsPerProfile: KEYWORD_LIMIT_PER_PROFILE,
  },
  [PLANS.AGENCY]: {
    businesses: AGENCY_BUSINESS_LIMIT,
    aiCreditsPerMonth: Infinity,
    auditsPerBusinessPer30Days: Infinity,
    keywordsPerProfile: KEYWORD_LIMIT_PER_PROFILE,
  },
} as const

export type PlanLimitAction =
  | "business:create"
  | "audit:trigger"
  | "ai:credit"
  | "keyword:add"

export interface LimitCheckContext {
  userId: string
  plan: string
  businessId?: string
}

export type LimitCheckResult =
  | { ok: true }
  | {
      ok: false
      code: "PLAN_LIMIT_EXCEEDED" | "CREDIT_LIMIT_EXCEEDED"
      upgradeTarget?: "PRO" | "AGENCY"
      error: string
      nextAvailableAt?: string
    }

export async function checkPlanLimit(
  ctx: LimitCheckContext,
  action: PlanLimitAction
): Promise<LimitCheckResult> {
  const { userId, plan, businessId } = ctx
  const limits = PLAN_LIMITS[plan as keyof typeof PLAN_LIMITS] ?? PLAN_LIMITS.FREE

  if (action === "business:create") {
    if (plan === PLANS.FREE) {
      const count = await db.businessProfile.count({
        where: { ownerId: userId, isActive: true },
      })
      if (count >= limits.businesses) {
        return {
          ok: false,
          code: "PLAN_LIMIT_EXCEEDED",
          upgradeTarget: "PRO",
          error: `Business limit reached for Free plan (${limits.businesses} max). Upgrade to Pro to add more.`,
        }
      }
    } else if (plan === PLANS.AGENCY) {
      const count = await db.businessProfile.count({
        where: { OR: [{ ownerId: userId }, { agencyId: userId }], isActive: true },
      })
      if (count >= limits.businesses) {
        return {
          ok: false,
          code: "PLAN_LIMIT_EXCEEDED",
          error: `Agency business limit reached (${limits.businesses} max).`,
        }
      }
    }
    return { ok: true }
  }

  if (action === "audit:trigger") {
    if (plan === PLANS.FREE && businessId) {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      const recentCount = await db.auditReport.count({
        where: { businessId, createdAt: { gte: since }, status: { not: "FAILED" } },
      })
      if (recentCount >= limits.auditsPerBusinessPer30Days) {
        const oldest = await db.auditReport.findFirst({
          where: { businessId, createdAt: { gte: since }, status: { not: "FAILED" } },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        })
        const nextAvailableAt = oldest
          ? new Date(oldest.createdAt.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
          : new Date().toISOString()
        return {
          ok: false,
          code: "PLAN_LIMIT_EXCEEDED",
          upgradeTarget: "PRO",
          error: `Audit limit reached for Free plan (${limits.auditsPerBusinessPer30Days} per 30 days).`,
          nextAvailableAt,
        }
      }
    }
    return { ok: true }
  }

  if (action === "ai:credit") {
    if (limits.aiCreditsPerMonth === Infinity) return { ok: true }
    const cycleStart = new Date()
    cycleStart.setDate(1)
    cycleStart.setHours(0, 0, 0, 0)
    const used = await db.aiCreditUsage.count({
      where: { userId, createdAt: { gte: cycleStart } },
    })
    if (used >= limits.aiCreditsPerMonth) {
      return {
        ok: false,
        code: "CREDIT_LIMIT_EXCEEDED",
        upgradeTarget: plan === PLANS.FREE ? "PRO" : "AGENCY",
        error: `AI credit limit reached (${limits.aiCreditsPerMonth}/month on ${plan} plan).`,
      }
    }
    return { ok: true }
  }

  if (action === "keyword:add") {
    if (!businessId) return { ok: true }
    const currentCount = await db.businessKeyword.count({ where: { businessId } })
    if (currentCount >= limits.keywordsPerProfile) {
      return {
        ok: false,
        code: "PLAN_LIMIT_EXCEEDED",
        error: `Keyword limit reached (${limits.keywordsPerProfile} per profile).`,
      }
    }
    return { ok: true }
  }

  return { ok: true }
}
