import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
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

function escapeCsv(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ""
  const str = String(value)
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

// GET /api/businesses/:id/keywords/export
// Streams all saved keywords as a CSV download.
// On failure returns 500 so the client can retry while keeping session results.
export const GET = requirePermission<Ctx>("keyword:export")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  try {
    const keywords = await db.businessKeyword.findMany({
      where: { businessId: id },
      orderBy: { createdAt: "desc" },
      select: {
        keyword: true,
        intent: true,
        difficultyScore: true,
        monthlyVolume: true,
        isPrimary: true,
        createdAt: true,
      },
    })

    const header = "keyword,intent,difficulty_score,monthly_volume,is_primary,added_at\n"
    const rows = keywords
      .map((k) =>
        [
          escapeCsv(k.keyword),
          escapeCsv(k.intent),
          escapeCsv(k.difficultyScore),
          escapeCsv(k.monthlyVolume),
          escapeCsv(k.isPrimary ? "true" : "false"),
          escapeCsv(k.createdAt.toISOString()),
        ].join(",")
      )
      .join("\n")

    const csv = header + rows
    const filename = `keywords-${id}-${new Date().toISOString().slice(0, 10)}.csv`

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    })
  } catch {
    return NextResponse.json(
      { error: "Export failed. Please retry.", code: "EXPORT_FAILED", retryable: true },
      { status: 500 }
    )
  }
})
