import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Prisma client singleton for the application.
 *
 * Adapter selection:
 *   - Neon (production): when DATABASE_URL contains "neon.tech" — uses the
 *     Neon serverless HTTP/WebSocket driver for low-latency edge deploys.
 *   - pg (local / any standard PostgreSQL): all other connection strings —
 *     uses the standard pg driver over TCP.
 *
 * In development, Next.js hot-reloads create new module instances on each
 * change. We pin the client to `globalThis` so the same instance (and pool)
 * is reused across hot-reloads.
 */

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    console.warn(
      "[db] DATABASE_URL is not set — DB queries will fail until DATABASE_URL is configured."
    );
    const adapter = new PrismaPg({
      connectionString:
        "postgresql://placeholder:placeholder@localhost:5432/placeholder",
    });
    return new PrismaClient({ adapter, log: ["error", "warn"] });
  }

  const isNeon = connectionString.includes("neon.tech");

  const adapter = isNeon
    ? new PrismaNeon({ connectionString })
    : new PrismaPg({ connectionString });

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });
}

export const db: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
