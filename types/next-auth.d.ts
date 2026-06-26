import type { DefaultSession } from "next-auth"

declare module "next-auth" {
  interface Session {
    user: {
      id: string
      role: string
      subscriptionPlan: string
      onboarded: boolean
    } & DefaultSession["user"]
    error?: string
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string
    role?: string
    subscriptionPlan?: string
    // Unix ms timestamp of the last time subscriptionPlan was read from the DB.
    // The JWT callback refreshes the plan if this is older than 60 seconds.
    subscriptionPlanFetchedAt?: number
    onboarded?: boolean
    // Encrypted (AES-256-GCM base64) OAuth tokens stored in JWT
    accessToken?: string
    refreshToken?: string
    accessTokenExpiry?: number
    error?: string
  }
}
