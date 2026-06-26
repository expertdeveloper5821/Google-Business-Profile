import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/db"
import { appendAuditLog } from "@/lib/audit-log"

export async function PATCH(req: NextRequest) {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const { businessName } = body as { businessName?: string }

  // Mark user as onboarded
  await db.user.update({
    where: { id: session.user.id },
    data: { onboarded: true },
  })

  // Create a starter business profile if a name was provided
  if (typeof businessName === "string" && businessName.trim()) {
    await db.businessProfile.create({
      data: {
        ownerId: session.user.id,
        name: businessName.trim(),
      },
    })
  }

  await appendAuditLog({
    userId: session.user.id,
    action: "ONBOARDING_COMPLETE",
    metadata: { businessName: businessName ?? null },
  })

  return NextResponse.json({ data: { onboarded: true } })
}
