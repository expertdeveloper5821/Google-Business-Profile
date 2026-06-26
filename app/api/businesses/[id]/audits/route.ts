import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import {
  FREE_AUDITS_PER_30_DAYS,
  FREE_AI_CREDITS_PER_MONTH,
  PRO_AI_CREDITS_PER_MONTH,
  PLANS,
} from "@/lib/constants"
import { env } from "@/lib/env"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string }> }

async function getAuthorizedBusiness(
  businessId: string,
  userId: string,
  role: string
): Promise<BusinessProfile | null> {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
}

// GET /api/businesses/:id/audits — list audit reports ordered by created_at DESC
export const GET = requirePermission<Ctx>("audit:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const audits = await db.auditReport.findMany({
    where: { businessId: id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      triggerType: true,
      summary: true,
      profileQualityScore: true,
      seoStrengthScore: true,
      reputationScore: true,
      activityLevelScore: true,
      competitorPositionScore: true,
      createdAt: true,
      completedAt: true,
      expiresAt: true,
    },
  })

  return NextResponse.json({ data: audits, meta: { count: audits.length } })
})

// POST /api/businesses/:id/audits — trigger a new AI business audit
export const POST = requirePermission<Ctx>("audit:trigger")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role
  const plan = session!.user.subscriptionPlan

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  // Free plan: 1 audit per 30-day rolling window per business
  if (plan === PLANS.FREE) {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    const recentCount = await db.auditReport.count({
      where: {
        businessId: id,
        createdAt: { gte: since },
        status: { not: "FAILED" },
      },
    })
    if (recentCount >= FREE_AUDITS_PER_30_DAYS) {
      const oldest = await db.auditReport.findFirst({
        where: { businessId: id, createdAt: { gte: since }, status: { not: "FAILED" } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      })
      const nextAvailableAt = oldest
        ? new Date(oldest.createdAt.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString()
        : new Date().toISOString()
      return NextResponse.json(
        {
          error: "Audit limit reached for Free plan (1 per 30 days).",
          code: "PLAN_LIMIT_EXCEEDED",
          upgradeTarget: "PRO",
          nextAvailableAt,
        },
        { status: 429 }
      )
    }
  }

  // AI credit check for Free and Pro plans (Agency has unlimited credits)
  const creditLimit =
    plan === PLANS.FREE
      ? FREE_AI_CREDITS_PER_MONTH
      : plan === PLANS.PRO
        ? PRO_AI_CREDITS_PER_MONTH
        : null

  if (creditLimit !== null) {
    const cycleStart = new Date()
    cycleStart.setDate(1)
    cycleStart.setHours(0, 0, 0, 0)
    const usedThisMonth = await db.aiCreditUsage.count({
      where: { userId, createdAt: { gte: cycleStart } },
    })
    if (usedThisMonth >= creditLimit) {
      return NextResponse.json(
        {
          error: `AI credit limit reached (${creditLimit}/month on ${plan} plan).`,
          code: "CREDIT_LIMIT_EXCEEDED",
          upgradeTarget: plan === PLANS.FREE ? "PRO" : "AGENCY",
        },
        { status: 429 }
      )
    }
  }

  // Gather GBP connection metadata to send to n8n
  const gbpConnection = await db.gbpConnection.findUnique({
    where: { businessId: id },
    select: { gbpLocationId: true, syncStatus: true, lastSyncedAt: true },
  })

  const jobId = crypto.randomUUID()
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 12 months

  await db.auditReport.create({
    data: {
      id: jobId,
      businessId: id,
      triggeredBy: userId,
      triggerType: "MANUAL",
      status: "PENDING",
      expiresAt,
    },
  })

  // Fire-and-forget: POST to n8n webhook with business context
  const webhookBase = env.N8N_WEBHOOK_URL
  if (webhookBase) {
    fetch(`${webhookBase}/business-audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId,
        businessId: id,
        gbpData: {
          locationId: gbpConnection?.gbpLocationId ?? null,
          syncStatus: gbpConnection?.syncStatus ?? null,
          lastSyncedAt: gbpConnection?.lastSyncedAt ?? null,
        },
      }),
    }).catch(() => {
      // n8n failure is non-blocking; audit stays PENDING until callback or timeout
    })
  }

  await appendAuditLog({
    userId,
    businessId: id,
    action: "AUDIT_TRIGGER",
    resourceType: "AuditReport",
    resourceId: jobId,
    metadata: { triggerType: "MANUAL", plan },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: { jobId } }, { status: 202 })
})
