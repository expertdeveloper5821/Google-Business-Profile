import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"

type Ctx = { params: Promise<{ id: string }> }

// GET /api/businesses/:id/social
// Returns all social connections for this business with status and account metadata.
export const GET = requirePermission<Ctx>("social:connect")(
  async (_req, { params }) => {
    const session = await auth()
    const { id: businessId } = await params
    const userId = session!.user.id
    const role = session!.user.role

    const business = await db.businessProfile.findUnique({
      where: { id: businessId, isActive: true },
    })
    if (!business) {
      return NextResponse.json({ error: "Business not found." }, { status: 404 })
    }
    if (
      role !== "ADMIN" &&
      business.ownerId !== userId &&
      business.agencyId !== userId
    ) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 })
    }

    const connections = await db.socialConnection.findMany({
      where: { businessId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        platform: true,
        platformPageId: true,
        pageName: true,
        pageImageUrl: true,
        status: true,
        tokenExpiry: true,
        lastSyncedAt: true,
        createdAt: true,
      },
    })

    return NextResponse.json({ data: { connections } })
  }
)
