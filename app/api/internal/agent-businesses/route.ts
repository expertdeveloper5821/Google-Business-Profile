import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { env } from "@/lib/env"

// GET /api/internal/agent-businesses
// Returns the IDs of all active businesses that have agent_enabled = true.
// Called by n8n on its weekly schedule to determine which businesses to process.
// Secured with the same CRON_SECRET Bearer token used by other internal endpoints.
export async function GET(req: Request) {
  const authorization = req.headers.get("authorization")
  const cronSecret = env.CRON_SECRET
  if (cronSecret && authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 })
  }

  const businesses = await db.businessProfile.findMany({
    where: { agentEnabled: true, isActive: true },
    select: { id: true },
  })

  return NextResponse.json({ data: businesses.map((b) => b.id) })
}
