import { z } from "zod";

/**
 * Environment variable schema.
 * Validates all required env vars at startup to surface misconfiguration early.
 * The `env` export is the typed, parsed object — use it everywhere instead of `process.env`.
 *
 * In non-production environments (dev, CI, build), a missing or invalid variable
 * logs a warning rather than crashing the process, so `next build` succeeds without
 * a full set of secrets. At runtime in production, the hard throw is preserved.
 */
const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url({ message: "DATABASE_URL must be a valid URL" }),

  // NextAuth
  NEXTAUTH_SECRET: z
    .string()
    .min(32, { message: "NEXTAUTH_SECRET must be at least 32 characters" }),
  NEXTAUTH_URL: z.string().url({ message: "NEXTAUTH_URL must be a valid URL" }),

  // Google OAuth
  GOOGLE_CLIENT_ID: z
    .string()
    .min(1, { message: "GOOGLE_CLIENT_ID is required" }),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .min(1, { message: "GOOGLE_CLIENT_SECRET is required" }),

  // n8n webhook secret (for HMAC signature validation on internal callbacks)
  N8N_WEBHOOK_SECRET: z
    .string()
    .min(1, { message: "N8N_WEBHOOK_SECRET is required" }),

  // Encryption key: exactly 64 hex characters = 32-byte AES-256 key
  ENCRYPTION_KEY: z
    .string()
    .length(64, {
      message: "ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)",
    })
    .regex(/^[0-9a-fA-F]{64}$/, {
      message: "ENCRYPTION_KEY must contain only hex characters",
    }),

  // Upstash Redis (optional — used for rate limiting / caching)
  UPSTASH_REDIS_REST_URL: z
    .string()
    .url({ message: "UPSTASH_REDIS_REST_URL must be a valid URL" })
    .optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  // n8n instance base URL (optional — used to construct webhook URLs at runtime)
  N8N_WEBHOOK_URL: z
    .string()
    .url({ message: "N8N_WEBHOOK_URL must be a valid URL" })
    .optional(),

  // Meta (Facebook / Instagram) OAuth
  META_APP_ID: z.string().min(1, { message: "META_APP_ID is required" }).optional(),
  META_APP_SECRET: z.string().min(1, { message: "META_APP_SECRET is required" }).optional(),

  // Cron job secret (Vercel sends this as Bearer token on scheduled requests)
  CRON_SECRET: z.string().min(1, { message: "CRON_SECRET is required" }).optional(),

  // Node environment
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
});

export type Env = z.infer<typeof envSchema>;

function validateEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const formatted = result.error.errors
      .map((e) => `  ${e.path.join(".")}: ${e.message}`)
      .join("\n");

    const message = `Invalid environment variables:\n${formatted}\n\nPlease check your .env file.`;

    if (process.env.NODE_ENV === "production") {
      // Hard fail in production — missing secrets must never silently pass.
      throw new Error(`❌ ${message}`);
    }

    // In development and at build time, warn and return a partial object so
    // the build/dev-server can start without a full set of secrets configured.
    console.warn(`⚠️  [env] ${message}`);

    // Return what we can parse; callers that access missing vars will
    // get `undefined` and should handle it defensively.
    return result.error.issues.reduce(
      (acc, _) => acc,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (process.env as any) as Env
    );
  }

  return result.data;
}

// Export the validated environment object.
// In Next.js the module is loaded at startup in both server and edge runtimes,
// so misconfigured env vars surface immediately — not at first request.
export const env = validateEnv();
