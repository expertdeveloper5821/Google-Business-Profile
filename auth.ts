import NextAuth from "next-auth"
import Google from "next-auth/providers/google"
import type { JWT } from "next-auth/jwt"
import { authConfig } from "./auth.config"
import { db } from "./lib/db"
import { encryptToken, decryptToken } from "./lib/token-encryption"
import { appendAuditLog } from "./lib/audit-log"
import { ROLES } from "./lib/constants"

async function refreshGoogleToken(token: JWT): Promise<JWT> {
  try {
    if (!token.refreshToken) throw new Error("No refresh token")

    const plainRefresh = decryptToken(token.refreshToken)

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        grant_type: "refresh_token",
        refresh_token: plainRefresh,
      }),
    })

    if (!response.ok) {
      const err = await response.text()
      throw new Error(`Token refresh failed (${response.status}): ${err}`)
    }

    const data = await response.json()

    return {
      ...token,
      accessToken: encryptToken(data.access_token as string),
      accessTokenExpiry: Date.now() + (data.expires_in as number) * 1000,
      // Google only returns a new refresh token if rotation is enabled
      refreshToken: data.refresh_token
        ? encryptToken(data.refresh_token as string)
        : token.refreshToken,
      error: undefined,
    }
  } catch {
    // Invalidate session — middleware will redirect to sign-in
    return { ...token, error: "RefreshTokenError" }
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          // Request offline access to obtain a refresh token
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
    ...authConfig.callbacks,

    async signIn({ user, account }) {
      if (!user.email) return false

      // Upsert user record
      const dbUser = await db.user.upsert({
        where: { email: user.email },
        create: {
          email: user.email,
          name: user.name ?? null,
          image: user.image ?? null,
          role: ROLES.BUSINESS_OWNER,
        },
        update: {
          name: user.name ?? null,
          image: user.image ?? null,
        },
        include: { subscription: true },
      })

      // Reject locked accounts
      if (dbUser.lockedUntil && dbUser.lockedUntil > new Date()) {
        return false
      }

      // Create FREE subscription on first login
      if (!dbUser.subscription) {
        await db.subscription.create({ data: { userId: dbUser.id } })
      }

      // Store encrypted OAuth tokens
      if (account?.access_token) {
        await db.account.upsert({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
          create: {
            userId: dbUser.id,
            provider: account.provider,
            providerAccountId: account.providerAccountId,
            accessTokenEnc: encryptToken(account.access_token),
            refreshTokenEnc: account.refresh_token
              ? encryptToken(account.refresh_token)
              : null,
            tokenExpiry: account.expires_at
              ? new Date(account.expires_at * 1000)
              : null,
            scope: account.scope ?? null,
          },
          update: {
            accessTokenEnc: encryptToken(account.access_token),
            refreshTokenEnc: account.refresh_token
              ? encryptToken(account.refresh_token)
              : undefined,
            tokenExpiry: account.expires_at
              ? new Date(account.expires_at * 1000)
              : undefined,
          },
        })
      }

      await appendAuditLog({
        userId: dbUser.id,
        action: "SIGN_IN",
        metadata: { provider: account?.provider ?? "unknown" },
      })

      return true
    },

    async jwt({ token, account, user, trigger, session }) {
      // Session update (e.g. after onboarding completes client-side)
      if (trigger === "update" && session) {
        if (typeof session.onboarded === "boolean") token.onboarded = session.onboarded
        return token
      }

      // Initial sign-in: populate token from DB
      if (account && user?.email) {
        const dbUser = await db.user.findUnique({
          where: { email: user.email },
          include: { subscription: true },
        })

        if (dbUser) {
          token.userId = dbUser.id
          token.role = dbUser.role
          token.subscriptionPlan = dbUser.subscription?.plan ?? "FREE"
          token.subscriptionPlanFetchedAt = Date.now()
          token.onboarded = dbUser.onboarded
        }

        if (account.access_token) {
          token.accessToken = encryptToken(account.access_token)
          token.refreshToken = account.refresh_token
            ? encryptToken(account.refresh_token)
            : undefined
          token.accessTokenExpiry = account.expires_at
            ? account.expires_at * 1000
            : Date.now() + 3600 * 1000
        }

        return token
      }

      // Recovery: userId missing from token (signed in before jwt callback wrote it).
      // Look up the user by email and backfill the missing claims so that the
      // session becomes fully hydrated without requiring a new sign-in.
      if (!token.userId && token.email) {
        try {
          const dbUser = await db.user.findUnique({
            where: { email: token.email as string },
            include: { subscription: true },
          })
          if (dbUser) {
            token.userId = dbUser.id
            token.role = dbUser.role
            token.subscriptionPlan = dbUser.subscription?.plan ?? "FREE"
            token.subscriptionPlanFetchedAt = Date.now()
            token.onboarded = dbUser.onboarded
          }
        } catch {
          // DB temporarily unavailable — pass token through; next request retries.
        }
      }

      // Refresh subscription plan from DB if it was last fetched more than 60s ago.
      // This ensures plan changes (e.g. upgrades) propagate to active sessions within 60s.
      const planFetchedAt = token.subscriptionPlanFetchedAt
      if (token.userId && (!planFetchedAt || Date.now() - planFetchedAt > 60_000)) {
        try {
          const sub = await db.subscription.findUnique({
            where: { userId: token.userId },
            select: { plan: true },
          })
          if (sub) {
            token.subscriptionPlan = sub.plan
            token.subscriptionPlanFetchedAt = Date.now()
          }
        } catch {
          // DB temporarily unavailable — keep existing plan in token.
        }
      }

      // Subsequent requests: return valid token or refresh
      if (
        token.accessTokenExpiry &&
        Date.now() < token.accessTokenExpiry
      ) {
        return token
      }

      return refreshGoogleToken(token)
    },

    async session({ session, token }) {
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
})
