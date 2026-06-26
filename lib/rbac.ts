import type { Role } from "./constants"

// Maps each action to the set of roles that are allowed to perform it.
// Any (action, role) pair not listed here is implicitly denied.
export const PERMISSIONS: Record<string, Role[]> = {
  // Business management
  "business:create": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "business:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "business:update": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "business:delete": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // GBP connection
  "gbp:connect": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "gbp:disconnect": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Content
  "content:generate": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "content:schedule": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "content:delete": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Reviews
  "review:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "review:reply": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "review:ai-reply": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "review:auto-reply:toggle": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Keywords
  "keyword:research": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "keyword:manage": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "keyword:export": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Audits
  "audit:trigger": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "audit:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Social connections
  "social:connect": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "social:disconnect": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Health score
  "health-score:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Analytics
  "analytics:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "analytics:export": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "analytics:agency": ["AGENCY", "ADMIN"],

  // AI Agent
  "agent:toggle": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "agent:read": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Subscription & billing
  "subscription:change": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Agency-specific
  "agency:manage-clients": ["AGENCY", "ADMIN"],

  // GDPR / user data
  "user:delete-data": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],
  "user:export-data": ["BUSINESS_OWNER", "AGENCY", "ADMIN"],

  // Admin-only
  "admin:users": ["ADMIN"],
  "admin:audit-log": ["ADMIN"],
  "admin:lock-user": ["ADMIN"],
  "admin:change-role": ["ADMIN"],
}

export type PermissionAction = keyof typeof PERMISSIONS

// Checks whether a role has permission to perform an action.
// Pure function — safe to call in tests without mocking Next.js.
export function hasPermission(role: Role, action: string): boolean {
  if (!Object.hasOwn(PERMISSIONS, action)) return false
  return PERMISSIONS[action].includes(role)
}

type RouteHandler<TContext = unknown> = (
  req: Request,
  ctx: TContext
) => Promise<Response>

// Higher-order function that wraps a Next.js App Router handler with an RBAC
// check. Returns HTTP 401 if unauthenticated, 403 if role lacks the permission.
// The underlying handler is never called on rejection, so no state mutation occurs.
export function requirePermission<TContext = unknown>(
  action: string
): (handler: RouteHandler<TContext>) => RouteHandler<TContext> {
  return function (handler: RouteHandler<TContext>): RouteHandler<TContext> {
    return async function (req: Request, ctx: TContext): Promise<Response> {
      // Dynamic import keeps next-auth out of pure-function test environments
      const { auth } = await import("@/auth")
      const session = await auth()

      if (!session?.user) {
        return Response.json(
          { error: "Unauthorized", code: "UNAUTHENTICATED" },
          { status: 401 }
        )
      }

      const role = session.user.role as Role

      if (!hasPermission(role, action)) {
        return Response.json(
          { error: "Forbidden", code: "PERMISSION_DENIED" },
          { status: 403 }
        )
      }

      return handler(req, ctx)
    }
  }
}
