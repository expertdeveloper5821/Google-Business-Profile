import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { PLANS } from "@/lib/constants"
import type { Plan } from "@/lib/constants"

const VALID_PLANS: Plan[] = [PLANS.FREE, PLANS.PRO, PLANS.AGENCY]
const VALID_STATUSES = ["ACTIVE", "CANCELLED", "PAST_DUE"]

// PATCH /api/user/subscription — update plan and/or subscription status.
// The JWT is re-issued with the updated plan on the next request (within 60s
// via the plan-freshness window in the JWT callback).
export const PATCH = requirePermission("subscription:change")(async (req) => {
  const session = await auth()
  const userId = session!.user.id

  let body: { plan?: string; status?: string }
  try {
    body = (await req.json()) as { plan?: string; status?: string }
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  const { plan, status } = body

  if (!plan && !status) {
    return NextResponse.json(
      { error: "At least one of plan or status must be provided." },
      { status: 422 }
    )
  }

  if (plan !== undefined && !VALID_PLANS.includes(plan as Plan)) {
    return NextResponse.json(
      { error: `Invalid plan. Valid values: ${VALID_PLANS.join(", ")}.` },
      { status: 422 }
    )
  }

  if (status !== undefined && !VALID_STATUSES.includes(status)) {
    return NextResponse.json(
      { error: `Invalid status. Valid values: ${VALID_STATUSES.join(", ")}.` },
      { status: 422 }
    )
  }

  const current = await db.subscription.findUnique({ where: { userId } })
  if (!current) {
    return NextResponse.json({ error: "Subscription not found." }, { status: 404 })
  }

  const updated = await db.subscription.update({
    where: { userId },
    data: {
      ...(plan ? { plan } : {}),
      ...(status ? { status } : {}),
    },
    select: { id: true, plan: true, status: true, aiCreditsUsed: true, aiCreditsMax: true, updatedAt: true },
  })

  await appendAuditLog({
    userId,
    action: "SUBSCRIPTION_CHANGE",
    resourceType: "Subscription",
    resourceId: updated.id,
    metadata: {
      previousPlan: current.plan,
      newPlan: updated.plan,
      previousStatus: current.status,
      newStatus: updated.status,
    },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: updated })
})
