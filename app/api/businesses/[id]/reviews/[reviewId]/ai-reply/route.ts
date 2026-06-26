import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { requirePermission } from "@/lib/rbac"
import { appendAuditLog } from "@/lib/audit-log"
import { env } from "@/lib/env"
import type { BusinessProfile } from "@prisma/client"

type Ctx = { params: Promise<{ id: string; reviewId: string }> }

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

// POST /api/businesses/:id/reviews/:reviewId/ai-reply
// Queues an AI reply generation via n8n. Returns 202 with jobId.
export const POST = requirePermission<Ctx>("review:ai-reply")(async (req, { params }) => {
  const session = await auth()
  const { id, reviewId } = await params
  const userId = session!.user.id
  const role = session!.user.role

  const business = await getAuthorizedBusiness(id, userId, role)
  if (!business) {
    return NextResponse.json({ error: "Business not found." }, { status: 404 })
  }

  const review = await db.review.findUnique({
    where: { id: reviewId },
    select: {
      id: true,
      businessId: true,
      gbpReviewId: true,
      reviewerName: true,
      starRating: true,
      reviewText: true,
    },
  })
  if (!review || review.businessId !== id) {
    return NextResponse.json({ error: "Review not found." }, { status: 404 })
  }

  const jobId = crypto.randomUUID()

  // Mark review as pending AI reply
  await db.review.update({
    where: { id: reviewId },
    data: { replyStatus: "UNREPLIED" },
  })

  const webhookBase = env.N8N_WEBHOOK_URL
  if (webhookBase) {
    fetch(`${webhookBase}/review-reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId,
        reviewId,
        businessId: id,
        businessName: business.name,
        review: {
          gbpReviewId: review.gbpReviewId,
          reviewerName: review.reviewerName,
          starRating: review.starRating,
          reviewText: review.reviewText,
        },
      }),
    }).catch(() => {
      // n8n failure is non-blocking; callback updates review when ready
    })
  }

  await appendAuditLog({
    userId,
    businessId: id,
    action: "AI_REPLY_REQUESTED",
    resourceType: "Review",
    resourceId: reviewId,
    metadata: { jobId },
    ipAddress: req.headers.get("x-forwarded-for") ?? null,
  })

  return NextResponse.json({ data: { jobId, reviewId } }, { status: 202 })
})
