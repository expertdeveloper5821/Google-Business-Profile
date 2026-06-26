import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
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

// PATCH /api/businesses/:id/reviews/auto-reply
// Toggles auto-reply for all new reviews on this business. Logs the change.
export const PATCH = requirePermission<Ctx>("review:auto-reply:toggle")(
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

    // Persist auto-reply preference on the business profile
    await db.businessProfile.update({
      where: { id },
      data: { autoReplyEnabled: body.enabled },
    })

    await appendAuditLog({
      userId,
      businessId: id,
      action: "AUTO_REPLY_TOGGLE",
      resourceType: "BusinessProfile",
      resourceId: id,
      metadata: { autoReplyEnabled: body.enabled },
      ipAddress: req.headers.get("x-forwarded-for") ?? null,
    })

    return NextResponse.json({ data: { autoReplyEnabled: body.enabled } })
  }
)
