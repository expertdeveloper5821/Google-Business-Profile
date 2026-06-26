import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { KEYWORD_LIMIT_PER_PROFILE } from "@/lib/constants"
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

// GET /api/businesses/:id/keywords — list saved keywords for a business
export const GET = requirePermission<Ctx>("keyword:manage")(async (_req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const keywords = await db.businessKeyword.findMany({
    where: { businessId: id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      keyword: true,
      intent: true,
      difficultyScore: true,
      monthlyVolume: true,
      isPrimary: true,
      createdAt: true,
    },
  })

  return NextResponse.json({ data: keywords, meta: { count: keywords.length } })
})

// POST /api/businesses/:id/keywords — add keywords to the profile (bulk or single)
// Body: { keywords: [{ keyword, intent?, difficultyScore?, monthlyVolume?, isPrimary? }] }
export const POST = requirePermission<Ctx>("keyword:manage")(async (req, { params }) => {
  const session = await auth()
  const { id } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  let body: { keywords: Array<{ keyword: string; intent?: string; difficultyScore?: number; monthlyVolume?: number; isPrimary?: boolean }> }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }

  if (!Array.isArray(body?.keywords) || body.keywords.length === 0) {
    return NextResponse.json({ error: "keywords array is required and must not be empty." }, { status: 422 })
  }

  // Validate each item
  const incoming = body.keywords.filter((k) => typeof k.keyword === "string" && k.keyword.trim().length > 0)
  if (incoming.length === 0) {
    return NextResponse.json({ error: "No valid keywords provided." }, { status: 422 })
  }

  // Enforce 500-keyword profile limit
  const currentCount = await db.businessKeyword.count({ where: { businessId: id } })
  const available = KEYWORD_LIMIT_PER_PROFILE - currentCount
  if (available <= 0) {
    return NextResponse.json(
      {
        error: `Keyword limit reached (${KEYWORD_LIMIT_PER_PROFILE} per profile).`,
        code: "KEYWORD_LIMIT_EXCEEDED",
      },
      { status: 422 }
    )
  }

  const toAdd = incoming.slice(0, available)

  // Upsert each keyword (unique on businessId + keyword)
  const results = await Promise.all(
    toAdd.map((k) =>
      db.businessKeyword.upsert({
        where: { businessId_keyword: { businessId: id, keyword: k.keyword.trim() } },
        update: {
          intent: k.intent ?? undefined,
          difficultyScore: k.difficultyScore ?? undefined,
          monthlyVolume: k.monthlyVolume ?? undefined,
          isPrimary: k.isPrimary ?? undefined,
          addedBy: userId,
        },
        create: {
          businessId: id,
          keyword: k.keyword.trim(),
          intent: k.intent ?? null,
          difficultyScore: k.difficultyScore ?? null,
          monthlyVolume: k.monthlyVolume ?? null,
          isPrimary: k.isPrimary ?? false,
          addedBy: userId,
        },
        select: { id: true, keyword: true },
      })
    )
  )

  await appendAuditLog({
    userId,
    businessId: id,
    action: "KEYWORD_ADD",
    resourceType: "BusinessKeyword",
    resourceId: id,
    metadata: { count: results.length },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json(
    {
      data: results,
      meta: {
        added: results.length,
        skipped: incoming.length - toAdd.length,
        total: currentCount + results.length,
      },
    },
    { status: 201 }
  )
})
