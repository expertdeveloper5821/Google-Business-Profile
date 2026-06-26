import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"

type Ctx = { params: Promise<{ id: string }> }

async function getAuthorizedBusiness(businessId: string, userId: string, role: string) {
  const business = await db.businessProfile.findUnique({
    where: { id: businessId, isActive: true },
    select: { id: true, ownerId: true, agencyId: true, agentEnabled: true },
  })
  if (!business) return null
  if (role === "ADMIN") return business
  if (role === "AGENCY" && (business.ownerId === userId || business.agencyId === userId))
    return business
  if (business.ownerId === userId) return business
  return null
}

// GET /api/businesses/:id/agent — returns current agent enabled state
export const GET = requirePermission<Ctx>("agent:read")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  return NextResponse.json({ data: { agentEnabled: business.agentEnabled } })
})

// PATCH /api/businesses/:id/agent — enable or disable the weekly AI agent
// n8n respects the flag on its next poll (within 5 min after disable)
export const PATCH = requirePermission<Ctx>("agent:toggle")(
  async (req, { params }) => {
    const session = await auth()
    const { id } = await params
    const userId = session!.user.id
    const role = session!.user.role

    const business = await getAuthorizedBusiness(id, userId, role)
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 })
    }

    let body: { enabled?: boolean }
    try {
      body = (await req.json()) as { enabled?: boolean }
    } catch {
      return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
    }

    if (typeof body.enabled !== "boolean") {
      return NextResponse.json(
        { error: "Field 'enabled' (boolean) is required." },
        { status: 422 }
      )
    }

    await db.businessProfile.update({
      where: { id },
      data: { agentEnabled: body.enabled },
    })

    await appendAuditLog({
      userId,
      businessId: id,
      action: "AGENT_ACTION",
      resourceType: "BusinessProfile",
      resourceId: id,
      metadata: { agentEnabled: body.enabled, action: "toggle" },
      ipAddress: req.headers.get("x-forwarded-for") ?? null,
    })

    return NextResponse.json({ data: { agentEnabled: body.enabled } })
  }
)
