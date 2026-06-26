import NextAuth from "next-auth"
import { authConfig } from "./auth.config"
import { NextRequest, NextResponse } from "next/server"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"

const { auth } = NextAuth(authConfig)

// Upstash Redis sliding-window rate limiter: 10 auth attempts per IP per 15 min.
// Initialised lazily so the app starts cleanly when Upstash env vars are absent.
let ratelimit: Ratelimit | null = null

function getRatelimiter(): Ratelimit | null {
  if (ratelimit) return ratelimit

  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN

  if (!url || !token) return null

  ratelimit = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    prefix: "rl:auth",
  })

  return ratelimit
}

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "127.0.0.1"
  )
}

export default auth(async function middleware(req) {
  const { nextUrl } = req
  const isAuthRoute = nextUrl.pathname.startsWith("/api/auth")

  // Apply rate limiting to auth endpoints when Redis is configured
  if (isAuthRoute) {
    const limiter = getRatelimiter()
    if (limiter) {
      const ip = getClientIp(req)
      const { success, limit, remaining } = await limiter.limit(ip)

      if (!success) {
        return new NextResponse("Too Many Requests", {
          status: 429,
          headers: {
            "X-RateLimit-Limit": String(limit),
            "X-RateLimit-Remaining": String(remaining),
            "Retry-After": "900",
          },
        })
      }
    }
  }

  // Redirect to sign-in when the token contains a refresh error
  const sessionError = (req as { auth?: { error?: string } }).auth?.error
  if (sessionError === "RefreshTokenError" && !isAuthRoute) {
    const signInUrl = new URL("/api/auth/signin", req.url)
    signInUrl.searchParams.set("error", "SessionExpired")
    return NextResponse.redirect(signInUrl)
  }

  // Redirect un-onboarded users to the onboarding wizard
  const user = (req as { auth?: { user?: { onboarded?: boolean } } }).auth?.user
  if (
    user &&
    user.onboarded === false &&
    !nextUrl.pathname.startsWith("/onboarding") &&
    !nextUrl.pathname.startsWith("/api/") &&
    !isAuthRoute
  ) {
    return NextResponse.redirect(new URL("/onboarding", req.url))
  }

  return NextResponse.next()
})

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
