import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import {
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

// POST /api/businesses/:id/content/regenerate
export const POST = requirePermission<Ctx>("content:generate")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role
  const plan = session!.user.subscriptionPlan

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  let body: { prompt?: unknown; previousJobId?: unknown }
  try {
    body = (await req.json()) as { prompt?: unknown; previousJobId?: unknown }
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : ""
  if (prompt.length < 3) {
    return NextResponse.json(
      { error: "Prompt must be at least 3 characters." },
      { status: 422 }
    )
  }

  const previousJobId =
    typeof body.previousJobId === "string" ? body.previousJobId : null

  // Verify the previous draft belongs to this business and user
  if (previousJobId) {
    const prev = await db.contentDraft.findUnique({
      where: { id: previousJobId },
      select: { businessId: true, createdBy: true },
    })
    if (!prev || prev.businessId !== id) {
      return NextResponse.json(
        { error: "Previous draft not found." },
        { status: 404 }
      )
    }
  }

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
    const used = await db.aiCreditUsage.count({
      where: { userId, createdAt: { gte: cycleStart } },
    })
    if (used >= creditLimit) {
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

  const primaryKeywords = await db.businessKeyword.findMany({
    where: { businessId: id, isPrimary: true },
    select: { keyword: true },
    take: 10,
  })

  const jobId = crypto.randomUUID()

  await db.contentDraft.create({
    data: {
      id: jobId,
      businessId: id,
      createdBy: userId,
      prompt,
      status: "PENDING",
      previousJobId,
    },
  })

  const webhookBase = env.N8N_WEBHOOK_URL
  if (webhookBase) {
    fetch(`${webhookBase}/content-generation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId,
        businessId: id,
        prompt,
        primaryKeywords: primaryKeywords.map((k) => k.keyword),
        businessContext: {
          name: business.name,
          category: business.category,
          description: business.description,
        },
        regeneration: true,
        previousJobId,
      }),
    }).catch(() => {})
  }

  await appendAuditLog({
    userId,
    businessId: id,
    action: "CONTENT_REGENERATE",
    resourceType: "ContentDraft",
    resourceId: jobId,
    metadata: { plan, previousJobId, promptLength: prompt.length },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: { jobId } }, { status: 202 })
})
