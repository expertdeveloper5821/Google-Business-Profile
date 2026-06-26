import { db } from "@/lib/db"

type Ctx = { params: Promise<{ jobId: string }> }

type JobType = "audit" | "content" | "unknown"

async function detectJobType(jobId: string): Promise<JobType> {
  const [audit, content] = await Promise.all([
    db.auditReport.findUnique({ where: { id: jobId }, select: { id: true } }),
    db.contentDraft.findUnique({ where: { id: jobId }, select: { id: true } }),
  ])
  if (audit) return "audit"
  if (content) return "content"
  return "unknown"
}

// GET /api/sse/:jobId
// Streams Server-Sent Events for a long-running job.
// Polls DB every 2 s and emits a terminal event when status becomes COMPLETED/FAILED.
// Sends `:keepalive` comments every poll to prevent proxy/browser timeouts.
// Emits a `timeout` event after 25 s so the client can decide whether to re-open.
export async function GET(req: Request, { params }: Ctx) {
  const { jobId } = await params
  const encoder = new TextEncoder()
  let closed = false

  // Detect client disconnect via the AbortSignal on the incoming request
  req.signal.addEventListener("abort", () => {
    closed = true
  })

  function encode(text: string): Uint8Array {
    return encoder.encode(text)
  }

  function sseEvent(event: string, data: unknown): string {
    return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  }

  const stream = new ReadableStream({
    async start(controller) {
      function enqueue(chunk: string) {
        if (closed) return
        try {
          controller.enqueue(encode(chunk))
        } catch {
          closed = true
        }
      }

      function close() {
        if (closed) return
        closed = true
        try {
          controller.close()
        } catch {
          // already closed
        }
      }

      try {
        // Tell EventSource to wait 5 s before reconnecting
        enqueue("retry: 5000\n\n")
        enqueue(sseEvent("connected", { jobId }))

        const jobType = await detectJobType(jobId)
        if (jobType === "unknown") {
          enqueue(sseEvent("error", { message: "Job not found." }))
          close()
          return
        }

        const POLL_MS = 2_000
        const MAX_MS = 25_000
        const started = Date.now()

        while (!closed && Date.now() - started < MAX_MS) {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, POLL_MS)
            // Cancel the timer immediately if the client disconnects
            req.signal.addEventListener("abort", () => {
              clearTimeout(t)
              resolve()
            }, { once: true })
          })

          if (closed) break

          // SSE comment — keeps the connection alive through proxies
          enqueue(": keepalive\n\n")

          if (jobType === "audit") {
            const audit = await db.auditReport.findUnique({
              where: { id: jobId },
              select: {
                id: true,
                status: true,
                profileQualityScore: true,
                seoStrengthScore: true,
                reputationScore: true,
                activityLevelScore: true,
                competitorPositionScore: true,
                summary: true,
                findings: true,
                actionItems: true,
                competitorData: true,
                completedAt: true,
              },
            })
            if (!audit) break
            if (audit.status === "COMPLETED" || audit.status === "FAILED") {
              enqueue(sseEvent("audit_complete", audit))
              close()
              return
            }
            enqueue(sseEvent("heartbeat", { status: audit.status }))
          } else {
            const draft = await db.contentDraft.findUnique({
              where: { id: jobId },
              select: {
                id: true,
                status: true,
                gbpPost: true,
                facebookPost: true,
                instagramCaption: true,
                hashtags: true,
                cta: true,
              },
            })
            if (!draft) break
            if (draft.status === "COMPLETED" || draft.status === "FAILED") {
              enqueue(sseEvent("content_complete", draft))
              close()
              return
            }
            enqueue(sseEvent("heartbeat", { status: draft.status }))
          }
        }

        // Reached 25-s limit — tell the client so it can decide to re-open
        enqueue(sseEvent("timeout", { message: "Reconnect to continue polling." }))
        close()
      } catch {
        close()
      }
    },
    cancel() {
      closed = true
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
