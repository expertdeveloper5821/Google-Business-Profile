import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
// Opt out of caching — health checks must always be live
export const dynamic = "force-dynamic";

type HealthStatus = {
  status: "ok" | "degraded";
  db: "connected" | "error";
  dbError?: string;
  timestamp: string;
};

/**
 * GET /api/health
 *
 * Returns a health status payload indicating overall application health and
 * database connectivity.
 *
 * Response codes:
 *   200 — application is healthy (or running with degraded DB in development)
 *   503 — database is unreachable in production
 */
export async function GET(): Promise<NextResponse<HealthStatus>> {
  const timestamp = new Date().toISOString();
  const isDev = process.env.NODE_ENV !== "production";

  let dbStatus: "connected" | "error" = "error";
  let dbError: string | undefined;

  try {
    // Lightweight connectivity check — raw query bypasses ORM overhead
    await db.$queryRaw`SELECT 1`;
    dbStatus = "connected";
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
    console.error("[health] DB connectivity check failed:", dbError);
  }

  const isHealthy = dbStatus === "connected";

  const payload: HealthStatus = {
    status: isHealthy ? "ok" : "degraded",
    db: dbStatus,
    timestamp,
    // Only expose the error detail in non-production environments
    ...(dbError && isDev ? { dbError } : {}),
  };

  // In development, degrade gracefully so engineers can work without a local DB.
  // In production, return 503 when the DB is unreachable.
  const httpStatus = isHealthy || isDev ? 200 : 503;

  return NextResponse.json(payload, { status: httpStatus });
}
