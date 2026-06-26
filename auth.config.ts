import type { NextAuthConfig } from "next-auth"

const PUBLIC_PATHS = [
  "/",
  "/api/health",
  "/api/auth",
]

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

// Edge-compatible config — no Node.js APIs, no Prisma, no crypto.
// Used exclusively by middleware.ts which runs on the Edge runtime.
export const authConfig: NextAuthConfig = {
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user
      if (isPublic(nextUrl.pathname)) return true
      if (!isLoggedIn) return false
      return true
    },
    session({ session, token }) {
      if (token.userId) session.user.id = token.userId
      if (token.role) session.user.role = token.role
      if (token.subscriptionPlan)
        session.user.subscriptionPlan = token.subscriptionPlan
      if (typeof token.onboarded === "boolean")
        session.user.onboarded = token.onboarded
      if (token.error) session.error = token.error
      return session
    },
  },
}
