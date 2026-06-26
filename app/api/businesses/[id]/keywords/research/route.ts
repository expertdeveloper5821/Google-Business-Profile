import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { FREE_AI_CREDITS_PER_MONTH, PRO_AI_CREDITS_PER_MONTH, PLANS } from "@/lib/constants"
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

// POST /api/businesses/:id/keywords/research
// Trigger a new keyword research job via n8n.
export const POST = requirePermission<Ctx>("keyword:research")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role
  const plan = session!.user.subscriptionPlan

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  // AI credit check (Agency has unlimited)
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

  const gbpConnection = await db.gbpConnection.findUnique({
    where: { businessId: id },
    select: { gbpLocationId: true },
  })

  const jobId = crypto.randomUUID()

  await db.keywordResearch.create({
    data: {
      id: jobId,
      businessId: id,
      triggeredBy: userId,
      status: "PENDING",
    },
  })

  const webhookBase = env.N8N_WEBHOOK_URL
  if (webhookBase) {
    fetch(`${webhookBase}/keyword-research`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId,
        businessId: id,
        businessName: business.name,
        category: business.category,
        location: business.address,
        gbpLocationId: gbpConnection?.gbpLocationId ?? null,
      }),
    }).catch(() => {
      // n8n failure is non-blocking; job stays PENDING until callback or timeout
    })
  }

  await appendAuditLog({
    userId,
    businessId: id,
    action: "KEYWORD_RESEARCH_TRIGGER",
    resourceType: "KeywordResearch",
    resourceId: jobId,
    metadata: { plan },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: { jobId } }, { status: 202 })
})
