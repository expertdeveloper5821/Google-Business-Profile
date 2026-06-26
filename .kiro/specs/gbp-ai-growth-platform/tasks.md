# Implementation Plan: GBP AI Growth Platform

## Overview

This plan converts the GBP AI Growth Platform design into discrete, ordered coding tasks for a Next.js 15 full-stack application. Tasks are sequenced so each step builds on the last — foundation first, then feature modules, then cross-cutting concerns (security, GDPR, admin), and finally property-based test validation. The implementation language is **TypeScript** throughout.

---

## Tasks

- [x] 1. Project scaffolding and core infrastructure
  - Initialise Next.js 15 app with TypeScript, Tailwind CSS, and the App Router (`npx create-next-app@latest`).
  - Install and configure Shadcn UI component library.
  - Install Prisma ORM with `@prisma/adapter-neon`; create `prisma/schema.prisma` with `provider = "postgresql"`.
  - Configure environment variable schema using `zod` for compile-time safety (`lib/env.ts`).
  - Create `lib/constants.ts` with plan limits, role names, retry intervals, and other shared constants.
  - Set up Vitest with `@vitest/coverage-v8`, Testing Library, and `fast-check` for property-based tests.
  - Create `GET /api/health` route that returns DB connectivity and environment status.
  - _Requirements: 1.1_

  - [x] 1.1 Scaffold Next.js 15 project with TypeScript, Tailwind CSS, Shadcn UI
    - Run create-next-app, install Shadcn, configure `tailwind.config.ts` and `components.json`
    - _Requirements: 1.1_

  - [x] 1.2 Configure Prisma ORM and environment validation
    - Create `prisma/schema.prisma` with PostgreSQL provider; write `lib/env.ts` with zod schema; add `GET /api/health`
    - _Requirements: 1.1_

  - [x] 1.3 Configure Vitest, Testing Library, and fast-check
    - Install `vitest`, `@testing-library/react`, `fast-check`; create `vitest.config.ts`; add test script to `package.json`
    - _Requirements: (testing infrastructure)_

- [ ] 2. Database schema — all 16 tables
  - [x] 2.1 Define core identity tables in Prisma schema
    - Write Prisma models for `users`, `accounts`, `subscriptions` with all columns, constraints, and indexes from the design.
    - _Requirements: 1.1, 1.6, 12.1_

  - [ ] 2.2 Define business and GBP tables in Prisma schema
    - Write Prisma models for `business_profiles`, `gbp_connections`, `health_scores` with all columns, constraints, and indexes.
    - _Requirements: 2.1, 3.1_

  - [-] 2.3 Define content and review tables in Prisma schema
    - Write Prisma models for `reviews`, `scheduled_posts`, `post_publications`, `audit_reports` with all columns, constraints, and indexes.
    - _Requirements: 6.1, 7.1, 4.7_

  - [-] 2.4 Define keyword, social, AI-credit, and agent tables in Prisma schema
    - Write Prisma models for `keyword_research`, `business_keywords`, `social_connections`, `ai_credit_usage`, `audit_log`, `agent_runs` with all columns, constraints, and indexes.
    - _Requirements: 8.1, 9.1, 11.8, 13.3_

  - [~] 2.5 Generate and apply initial Prisma migration
    - Run `prisma migrate dev --name init`; verify all 16 tables created; seed script for dev-mode default data.
    - _Requirements: (all DB-backed requirements)_

- [x] 3. Authentication — Google OAuth, NextAuth.js v5, RBAC middleware
  - [x] 3.1 Implement NextAuth.js v5 with Google provider
    - Create `auth.ts` (NextAuth config); configure Google provider with `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`; set `strategy: "jwt"`.
    - Add `signIn` callback: upsert `users` record, assign `BUSINESS_OWNER` role on first login; attach `userId`, `role`, `subscriptionPlan` to JWT in `jwt` callback.
    - Create `app/api/auth/[...nextauth]/route.ts`.
    - _Requirements: 1.1, 1.2, 1.3_

  - [x] 3.2 Implement session token encryption and silent refresh
    - Implement `lib/token-encryption.ts`: `encryptToken(plaintext)` and `decryptToken(ciphertext)` using AES-256-GCM (random 12-byte IV, base64-encoded `iv+authTag+ciphertext`).
    - In NextAuth `jwt` callback, detect access-token expiry, call Google token endpoint with refresh token, re-encrypt and persist new tokens.
    - If refresh fails, invalidate session and redirect to sign-in with session-expiry message.
    - _Requirements: 1.4, 1.6, 13.1_

  - [x]* 3.3 Write property test for token encryption round-trip (Property 10)
    - **Property 10: Token Encryption Round-Trip** — for any token string, `decrypt(encrypt(token)) === token` and `encrypt(token) !== token`.
    - **Validates: Requirements 1.6, 13.1**

  - [x] 3.4 Implement RBAC middleware and permissions matrix
    - Create `middleware.ts`: validate JWT session on every protected route; attach user context.
    - Create `lib/rbac.ts`: define `PERMISSIONS` map keyed by action → allowed roles; export `requirePermission(action)` higher-order function that wraps API route handlers and returns 403 on violation.
    - _Requirements: 1.8, 12.1_

  - [x]* 3.5 Write property test for RBAC rejection completeness (Property 11)
    - **Property 11: RBAC Rejection Completeness** — for any action × role pair where role lacks permission, `requirePermission` returns HTTP 403 and does not mutate state.
    - **Validates: Requirements 1.8, 12.1**

  - [x] 3.6 Implement audit log service and sign-in event recording
    - Create `lib/audit-log.ts`: `appendAuditLog({ userId, businessId, action, resourceType, resourceId, metadata, ipAddress })` — INSERT only, never UPDATE.
    - Hook into NextAuth `signIn` callback to record `SIGN_IN` events with timestamp, userId, IP.
    - Grant DB user `INSERT + SELECT` only on `audit_log` (migration script).
    - _Requirements: 1.7, 13.3_

  - [x] 3.7 Implement rate limiting and brute-force lockout
    - Add Upstash Redis sliding-window rate limiter in middleware: 10 auth attempts/IP/15 min.
    - Implement account-lockout counter: 100 failed auth attempts in 60 min → set `locked_until` on user → alert Admin.
    - _Requirements: 13.6_

  - [x] 3.8 Implement onboarding wizard UI
    - Create `app/onboarding/page.tsx` with multi-step wizard; on completion, set `users.onboarded = true` via `PATCH /api/user/onboarding`.
    - Route new users to `/onboarding` on first sign-in.
    - _Requirements: 1.3_

- [x] 4. Checkpoint — core infrastructure
  - Ensure all tests pass, verify `GET /api/health` returns 200 with DB connected, confirm RBAC middleware rejects 403 for unauthorized routes. Ask the user if questions arise.

- [x] 5. Business profile CRUD APIs and UI
  - [x] 5.1 Implement business profile API routes
    - `GET /api/businesses`, `POST /api/businesses`, `GET /api/businesses/:id`, `PATCH /api/businesses/:id`, `DELETE /api/businesses/:id`.
    - Apply `requirePermission` on each route; enforce plan limit (Free = 1 business) before POST.
    - _Requirements: 2.1, 12.2_

  - [x] 5.2 Implement business profile management UI
    - `app/dashboard/businesses/page.tsx`: list businesses with add/edit/delete actions.
    - `app/dashboard/businesses/new/page.tsx`: creation form with Shadcn UI components.
    - Wire to React Query hooks for data fetching and mutations.
    - _Requirements: 2.1_

- [ ] 6. GBP Integration — OAuth, sync, cron
  - [~] 6.1 Implement GBP OAuth connect/disconnect flow
    - `POST /api/businesses/:id/gbp/connect`: generate Google OAuth URL with `business.manage` scope, store `state` in session.
    - `GET /api/businesses/:id/gbp/callback`: exchange code for tokens, encrypt both tokens, INSERT `gbp_connections` record.
    - `POST /api/businesses/:id/gbp/disconnect`: revoke token via `https://oauth2.googleapis.com/revoke`, soft-delete synced data, update `gbp_connections.sync_status`.
    - _Requirements: 2.1, 2.8_

  - [~] 6.2 Implement GBP sync service functions
    - Create `lib/gbp/sync.ts`: `syncBusinessInfo(businessId)`, `syncReviews(businessId)`, `syncInsights(businessId)`.
    - Each function decrypts token, calls GBP API, UPSERTs results in DB, updates `last_synced_at`.
    - On partial field failure, retain successfully fetched fields and log failed fields for retry.
    - On API error, log error, retain stale data, set `sync_status = 'ERROR'`, schedule notification.
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6_

  - [~] 6.3 Implement Vercel Cron job for GBP sync
    - `GET /api/cron/gbp-sync`: SELECT all active GBP connections, call `syncBusinessInfo` + `syncInsights` (24 h), `syncReviews` (60 min) based on `last_synced_at`.
    - Add `vercel.json` cron entry `"*/1 * * * *"` (dispatches both 24h and 60min checks each minute, gated internally).
    - Update `last_synced_at` and expose via `GET /api/businesses/:id/gbp/sync-status`.
    - _Requirements: 2.3, 2.4, 2.5, 2.7_

  - [~] 6.4 Build GBP connection management UI
    - `app/dashboard/businesses/[id]/gbp/page.tsx`: connect/disconnect button, sync-status indicator, last-synced timestamp (auto-updates via React Query polling).
    - _Requirements: 2.5, 2.8_

- [ ] 7. GBP Health Score Engine
  - [~] 7.1 Implement health score computation library
    - Create `lib/health-score/compute.ts`: pure function `computeHealthScore(snapshot: BusinessSnapshot): HealthScoreResult`.
    - Compute six weighted sub-scores: profile completeness, review quantity/rating, photo count/recency, GBP post frequency, keyword presence (≥3 keywords), local SEO signals (NAP, category, hours).
    - Return integer total [0, 100], individual sub-scores, factor breakdown, and recommendations (min 3, ranked by `factorWeight × deficit`).
    - Treat missing fields as zero with a `dataGap` flag.
    - _Requirements: 3.1, 3.2, 3.3, 3.6, 3.7, 3.8_

  - [ ]* 7.2 Write property test for Health Score bounds (Property 1)
    - **Property 1: Health Score Bounds** — for any valid `BusinessSnapshot`, `computeHealthScore(snapshot).score` is an integer in `[0, 100]`.
    - **Validates: Requirements 3.1, 3.2**

  - [ ]* 7.3 Write property test for Health Score factor monotonicity (Property 2)
    - **Property 2: Health Score Factor Monotonicity** — for any snapshots A and B where every factor in B ≥ corresponding factor in A, `score(B) >= score(A)`.
    - **Validates: Requirements 3.2**

  - [~] 7.4 Implement health score persistence and history API
    - After each GBP sync (post-`syncBusinessInfo`), call `computeHealthScore`, INSERT into `health_scores` table.
    - `GET /api/businesses/:id/health-score`: return current score + breakdown + recommendations.
    - `GET /api/businesses/:id/health-score/history`: return 90-day trend (daily rows, ordered by `computed_at DESC`).
    - _Requirements: 3.4, 3.5_

  - [~] 7.5 Build Health Score dashboard widget UI
    - `app/dashboard/businesses/[id]/health/page.tsx`: circular gauge with color bands (red/amber/green), factor breakdown accordion, 90-day line chart (Recharts), top-3 recommendation cards.
    - _Requirements: 3.3, 3.5, 3.6, 3.7_

- [x] 8. AI Business Audit — n8n integration
  - [x] 8.1 Implement audit trigger API and PENDING record creation
    - `POST /api/businesses/:id/audits`: check plan limit (Free = 1/30d), check AI credits, INSERT `audit_reports` with `status = 'PENDING'`, POST to n8n webhook `business-audit` with `{ jobId, businessId, gbpData }`, return `202 { jobId }`.
    - `GET /api/businesses/:id/audits`: list reports ordered by `created_at DESC`.
    - `GET /api/businesses/:id/audits/:auditId`: return full report.
    - _Requirements: 4.1, 4.4, 4.5, 4.6, 4.7_

  - [x] 8.2 Implement audit callback and SSE broadcast
    - `POST /api/internal/audit-callback`: validate HMAC-SHA256 signature (`X-N8N-Signature`), UPDATE `audit_reports` with COMPLETED status and all dimension scores/findings, broadcast `audit_complete` SSE event.
    - `GET /api/sse/:jobId`: Server-Sent Events endpoint for long-poll result delivery.
    - Set `expires_at = created_at + 12 months` on INSERT.
    - _Requirements: 4.4, 4.7_

  - [x] 8.3 Implement audit plan-limit and credit enforcement
    - In `POST /api/businesses/:id/audits`: query `audit_reports` count within last 30 days for Free plan; reject with 429 + next-available date message if exceeded.
    - Deduct AI credit after successful callback; INSERT into `ai_credit_usage`.
    - _Requirements: 4.5, 4.6, 5.7, 12.2_

  - [x]* 8.4 Write property test for audit dimension completeness (Property 14)
    - **Property 14: Audit Report Dimension Completeness** — for any audit result where `availableDataPoints >= 2` for a dimension, that dimension has `score` in `[0, 100]` and is not marked `"Insufficient Data"`.
    - **Validates: Requirements 4.2, 4.8**

  - [x] 8.5 Build audit report UI
    - `app/dashboard/businesses/[id]/audits/page.tsx`: list of past audits with status badges.
    - `app/dashboard/businesses/[id]/audits/[auditId]/page.tsx`: full report with radar chart (5 dimensions), findings list, prioritized action items, competitor comparison table.
    - SSE listener to auto-update pending audits.
    - _Requirements: 4.2, 4.3_

- [ ] 9. AI Content Studio — generation, drafts, credits
  - [~] 9.1 Implement content generation API
    - `POST /api/businesses/:id/content/generate`: validate prompt length ≥ 3 chars (422 if not), check AI credit limit, INSERT content draft (`status = 'PENDING'`, `jobId`), POST to n8n `content-generation` webhook with business context + primary keywords, return `202 { jobId }`.
    - `POST /api/businesses/:id/content/regenerate`: same flow with regeneration flag; pass previous `jobId` so n8n can enforce ≤70% token overlap.
    - _Requirements: 5.1, 5.2, 5.4, 5.7, 5.8_

  - [~] 9.2 Implement content callback, credit deduction, and draft CRUD
    - `POST /api/internal/content-callback`: validate HMAC, UPDATE draft with generated content, INCREMENT `ai_credit_usage`.
    - `GET /api/businesses/:id/content/drafts`, `PATCH /api/businesses/:id/content/drafts/:draftId`, `DELETE /api/businesses/:id/content/drafts/:draftId`.
    - _Requirements: 5.6, 5.7, 5.8, 5.9_

  - [ ]* 9.3 Write property test for content character limit compliance (Property 3)
    - **Property 3: Content Character Limit Compliance** — for any generated content object, `gbpPost.length <= 1500`, `facebookPost.length <= 63206`, `instagramCaption.length <= 2200`, `cta.length <= 150`.
    - **Validates: Requirements 5.3**

  - [ ]* 9.4 Write property test for content regeneration divergence (Property 4)
    - **Property 4: Content Regeneration Divergence** — for any prior output and regeneration output for the same content type, token overlap ≤ 70%.
    - **Validates: Requirements 5.5**

  - [ ]* 9.5 Write property test for AI credit limit enforcement (Property 5)
    - **Property 5: AI Credit Limit Enforcement** — for any sequence of Free-plan generation requests, requests are accepted only while `monthly_count < 10`; the 11th and beyond are rejected before generation is initiated.
    - **Validates: Requirements 5.7, 12.2**

  - [~] 9.6 Build Content Studio UI
    - `app/dashboard/businesses/[id]/content/page.tsx`: prompt input, Generate button, five content panels (GBP post, Facebook, Instagram, hashtags, CTA) with live character counters, Regenerate per-panel, edit-in-place, Save Draft / Schedule buttons.
    - Credit meter widget showing monthly usage vs limit with upgrade CTA when limit reached.
    - SSE listener for generation progress.
    - _Requirements: 5.1, 5.2, 5.3, 5.6, 5.7, 5.9_

- [x] 10. Checkpoint — AI modules
  - Ensure all tests pass, confirm audit and content-generation flows return 202 and update DB correctly. Ask the user if questions arise.

- [ ] 11. Content Scheduling — scheduler, cron, retry
  - [~] 11.1 Implement scheduler CRUD and lead-time validation
    - `POST /api/businesses/:id/posts`: validate `scheduledAt >= now + 5min` and `scheduledAt <= now + 1year`, INSERT `scheduled_posts` with `status = 'SCHEDULED'` or `'DRAFT'`.
    - `GET /api/businesses/:id/posts` (with status filter), `PATCH /api/businesses/:id/posts/:postId`, `DELETE /api/businesses/:id/posts/:postId`: reject edit/delete if `scheduledAt <= now`.
    - `POST /api/businesses/:id/posts/:postId/publish`: set `status = 'PUBLISHING'`, immediately publish.
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.8_

  - [ ]* 11.2 Write property test for scheduling lead-time invariant (Property 6)
    - **Property 6: Scheduling Lead Time Invariant** — for any `scheduledAt` value, `POST /api/businesses/:id/posts` rejects if `scheduledAt < now + 5min` or `scheduledAt > now + 1year`.
    - **Validates: Requirements 6.2**

  - [~] 11.3 Implement publish-scheduled cron and retry logic
    - Create `lib/scheduler/publish.ts`: `publishPost(post)` calls GBP, Facebook, and Instagram APIs as needed; on failure increments `retry_count`, calculates backoff `[30s, 60s, 120s]`, re-queues; after 3 failures marks `status = 'FAILED'`.
    - `GET /api/cron/publish-scheduled`: SELECT posts WHERE `status = 'SCHEDULED' AND scheduledAt <= now()`, call `publishPost`, INSERT `post_publications` records.
    - Record `POST_PUBLISH` in audit log.
    - _Requirements: 6.3, 6.6, 6.7_

  - [ ]* 11.4 Write property test for scheduler exponential backoff (Property 7)
    - **Property 7: Scheduler Exponential Backoff** — for any failing post, retry delays are exactly `[30000ms, 60000ms, 120000ms]`, and after the 3rd failure `status = 'FAILED'` with no further retries.
    - **Validates: Requirements 6.6, 6.7**

  - [~] 11.5 Build content calendar UI
    - `app/dashboard/businesses/[id]/calendar/page.tsx`: monthly calendar grid showing scheduled posts with platform badges, countdown timers, status indicators.
    - Draft list panel with edit/delete actions.
    - _Requirements: 6.9_

- [x] 12. Review Management — sync, manual reply, AI reply, auto-reply
  - [x] 12.1 Implement review list and filter API
    - `GET /api/businesses/:id/reviews`: paginated list with filters `{ starRating, replyStatus, dateFrom, dateTo }`, ordered by `review_date DESC`.
    - _Requirements: 7.1, 7.7_

  - [x] 12.2 Implement manual reply and character-limit validation
    - `POST /api/businesses/:id/reviews/:reviewId/reply`: validate reply ≤ 4,096 chars (if over, return 422 with count and max); POST to GBP API within 10 s; UPDATE `reviews.reply_text`, `reply_status = 'REPLIED'`; INSERT `REVIEW_REPLY` audit log.
    - On GBP API rejection, return error message and preserve draft.
    - _Requirements: 7.2, 7.8, 7.10_

  - [x] 12.3 Implement AI reply generation and auto-reply toggle
    - `POST /api/businesses/:id/reviews/:reviewId/ai-reply`: INSERT pending callback record, POST to n8n `review-reply` webhook, return `202 { jobId }`.
    - `POST /api/internal/review-reply-callback`: validate HMAC, UPDATE review with generated reply (or `AUTO_REPLY_FAILED` on error), post reply to GBP API if auto-reply.
    - `PATCH /api/businesses/:id/reviews/auto-reply`: update `auto_reply_enabled` on `business_profiles`; INSERT `AUTO_REPLY_TOGGLE` audit log.
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.9_

  - [ ]* 12.4 Write property test for review reply tone correctness (Property 8)
    - **Property 8: Review Reply Tone Correctness** — for any AI-generated reply with `starRating in [1..5]`, the tone classification function returns `'positive'` for ratings ≥ 4 and `'empathetic'` for ratings ≤ 3, and the reply includes the business name.
    - **Validates: Requirements 7.3**

  - [x] 12.5 Build review management UI
    - `app/dashboard/businesses/[id]/reviews/page.tsx`: review list with star filter chips, reply-status tabs, date range picker.
    - Reply drawer: manual text area with char counter, "Generate AI Reply" button, submit/cancel.
    - Auto-reply toggle with confirmation dialog.
    - _Requirements: 7.1, 7.2, 7.3, 7.7_

- [ ] 13. Keyword Research — n8n workflow, management, export
  - [~] 13.1 Implement keyword research trigger and callback APIs
    - `POST /api/businesses/:id/keywords/research`: check plan/credits, INSERT `keyword_research` (PENDING), POST to n8n `keyword-research` webhook, return `202 { jobId }`.
    - `GET /api/businesses/:id/keywords/research/:researchId`: return results or polling status.
    - `POST /api/internal/keyword-callback`: validate HMAC, UPDATE `keyword_research` with `keywords` JSONB (max 100, min 20 validated).
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.7_

  - [ ]* 13.2 Write property test for keyword research minimum coverage (Property 9)
    - **Property 9: Keyword Research Minimum Coverage** — for any keyword results array of length ≥ 20, there are at least 3 local, 3 long-tail, 3 GBP-specific, and 3 competitor keywords.
    - **Validates: Requirements 8.1, 8.4**

  - [~] 13.3 Implement saved keyword management and CSV export
    - `GET /api/businesses/:id/keywords`, `POST /api/businesses/:id/keywords` (enforce 500-keyword limit per profile), `DELETE /api/businesses/:id/keywords/:keywordId`.
    - `GET /api/businesses/:id/keywords/export`: streaming CSV download via `Response` with `Content-Disposition: attachment`.
    - On export failure, return 500 with retryable error; preserve session-side research results.
    - _Requirements: 8.5, 8.6, 8.8_

  - [~] 13.4 Build keyword research UI
    - `app/dashboard/businesses/[id]/keywords/page.tsx`: research trigger panel, results table with intent badges, difficulty/volume columns, bulk-add to profile, CSV export button, saved-keywords list with delete.
    - _Requirements: 8.1, 8.2, 8.5, 8.6_

- [x] 14. Social Media Integration — Meta OAuth, publish, sync
  - [x] 14.1 Implement Meta OAuth connect/disconnect
    - `POST /api/businesses/:id/social/facebook/connect`: generate Meta OAuth URL with Page scopes.
    - `GET /api/social/facebook/callback`: exchange code, encrypt token, INSERT `social_connections` (FACEBOOK). Note: top-level fixed URI (same pattern as GBP) required for Meta's registered redirect URI.
    - `POST /api/businesses/:id/social/instagram/connect`: link Instagram via linked Facebook Page.
    - `POST /api/businesses/:id/social/:platform/disconnect`: revoke Meta token, set `status = 'DISCONNECTED'`.
    - `GET /api/businesses/:id/social`: list all connections with status + account name.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.9, 9.10_

  - [x] 14.2 Implement Facebook and Instagram publish functions
    - `lib/social/facebook.ts`: `publishFacebookPost(pageId, accessToken, content)` → `POST /{page-id}/feed`.
    - `lib/social/instagram.ts`: `publishInstagramPost(igUserId, accessToken, content)` → two-step container create → poll status → publish.
    - Both functions handle API errors, return `{ platformPostId, publishedAt }` or throw typed error.
    - Wired into `lib/scheduler/publish.ts` replacing placeholders; publication recorded in `post_publications`.
    - _Requirements: 9.5, 9.6, 9.7_

  - [x] 14.3 Implement engagement metrics sync cron (n8n workflow 6 callback)
    - `POST /api/internal/engagement-sync`: validate HMAC, UPDATE `post_publications` with `likes_count`, `comments_count`, `shares_count`, `reach_count`, `metrics_synced_at`.
    - `GET /api/internal/pending-publications`: return publications needing sync (last 7 days, `metrics_synced_at` null or > 24 h ago).
    - _Requirements: 9.8_

  - [x] 14.4 Build social connections management UI
    - `app/dashboard/businesses/[id]/social/page.tsx`: Facebook Page + Instagram connection cards with connect/disconnect buttons, status badge, account avatar.
    - Error recovery panel on OAuth denial/token expiry.
    - Instagram prerequisite notice when Facebook is not yet connected.
    - _Requirements: 9.3, 9.4, 9.9_

- [x] 15. Checkpoint — integration modules
  - Ensure all tests pass, confirm social publish functions return correct shaped responses with mocked Meta API. Ask the user if questions arise.

- [x] 16. Analytics Dashboard
  - [x] 16.1 Implement analytics aggregation API
    - `GET /api/businesses/:id/analytics?from=&to=`: aggregate from `health_scores` (90-day trend), `reviews` (count, avg rating, new/week), `scheduled_posts` + `post_publications` (frequency, engagement by platform), `audit_reports` (recommendation history).
    - Validate date range min 7d / max 365d; respond within 3 seconds (indexed queries).
    - `GET /api/analytics/agency`: cross-business aggregate for Agency role.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.8_

  - [x] 16.2 Implement analytics export (CSV + PDF)
    - `GET /api/businesses/:id/analytics/export?format=csv|pdf`: generate export server-side; for PDF use `@react-pdf/renderer`; return as streaming download.
    - _Requirements: 10.7_

  - [x] 16.3 Build analytics dashboard UI
    - `app/dashboard/businesses/[id]/analytics/page.tsx`: Health Score trend line chart, review growth bar chart, posting frequency chart, engagement metrics per platform (with "Data Unavailable" fallback), AI recommendation history timeline, date-range picker (7–365 days), export CSV/PDF buttons.
    - Agency view: business selector + aggregate view.
    - _Requirements: 10.1–10.8_

- [ ] 17. AI Marketing Agent — weekly workflow, enable/disable, run history
  - [~] 17.1 Implement agent enable/disable and run history APIs
    - `PATCH /api/businesses/:id/agent`: update `business_profiles.agent_enabled`; if disabling, must take effect within 5 min (n8n respects flag on next poll); INSERT audit log.
    - `GET /api/businesses/:id/agent/runs`: list `agent_runs` ordered by `week_start DESC`.
    - `GET /api/businesses/:id/agent/runs/:runId`: full run summary with skipped steps.
    - `GET /api/internal/agent-businesses`: return `businessId` list where `agent_enabled = TRUE` (called by n8n).
    - _Requirements: 11.1, 11.7, 11.8_

  - [~] 17.2 Implement agent callback and summary publishing
    - `POST /api/internal/agent-callback`: validate HMAC, INSERT/UPDATE `agent_runs` (COMPLETED or PARTIAL), link `audit_report_id`, `keyword_research` IDs, compute `health_score_delta`.
    - Record all agent actions in `audit_log` (AGENT_ACTION).
    - Trigger notification within 120s of completion (in-app notification record + optional email).
    - _Requirements: 11.2, 11.3, 11.8, 11.9_

  - [~] 17.3 Implement agent content validity check
    - In `lib/agent/validate.ts`: `isReadyToSchedule(piece): boolean` — returns true iff `piece.title.trim() !== ''`, `piece.bodyText.trim() !== ''`, and `piece.keywords.length >= 1`.
    - Apply in agent-callback handler before marking pieces `ready-to-schedule`.
    - _Requirements: 11.4_

  - [ ]* 17.4 Write property test for agent content validity (Property 13)
    - **Property 13: Agent Content Validity** — for any content piece, `isReadyToSchedule(piece)` returns `true` iff `title`, `bodyText` are non-empty and `keywords` has ≥ 1 entry; all other combinations return `false`.
    - **Validates: Requirements 11.4**

  - [~] 17.5 Implement high-opportunity keyword recommendation logic
    - In `lib/agent/keywords.ts`: `identifyOpportunities(newKeywords, savedKeywords)` — filters for keywords with `volume >= medianVolume * 1.20` OR `difficulty <= medianDifficulty * 0.85`; returns annotated recommendation list.
    - _Requirements: 11.5_

  - [~] 17.6 Build AI Marketing Agent UI
    - `app/dashboard/businesses/[id]/agent/page.tsx`: enable/disable toggle with confirmation, run history table, run detail modal (steps completed, skipped steps, health score delta, keyword recommendations, content pieces generated).
    - Weekly summary notification banner.
    - _Requirements: 11.1–11.9_

- [ ] 18. Subscription Plans and plan-limit enforcement
  - [~] 18.1 Implement plan-limit service layer
    - Create `lib/plans/limits.ts`: export `PLAN_LIMITS` object; `checkPlanLimit(userId, action): Promise<LimitCheckResult>`.
    - Enforce in each relevant API route: Free audit (1/30d), Free AI credits (10/month), Free businesses (1), Agency businesses (50), keyword-profile limit (500).
    - On limit exceeded, return 403 with `{ code: 'PLAN_LIMIT_EXCEEDED', upgradeTarget: 'PRO' | 'AGENCY' }`.
    - _Requirements: 12.2, 12.3, 12.4, 12.6_

  - [ ]* 18.2 Write property test for plan limit rejection (Property 12)
    - **Property 12: Plan Limit Rejection** — for any action × plan pair where the action exceeds the plan's limit, the API rejects with 403 and the underlying resource count remains unchanged.
    - **Validates: Requirements 12.2, 12.3, 12.4, 12.6**

  - [~] 18.3 Implement subscription plan-change handler
    - `PATCH /api/user/subscription`: update `subscriptions.plan + status`; apply within 60s for active sessions (JWT re-issued on next request with updated plan); INSERT `SUBSCRIPTION_CHANGE` audit log.
    - _Requirements: 12.5, 12.7_

  - [~] 18.4 Build upgrade prompt UI components
    - Reusable `<UpgradePrompt>` component: shows current plan limit, feature name, target plan; requires explicit dismiss; used across all plan-gated actions.
    - `app/dashboard/billing/page.tsx`: current plan display, upgrade options.
    - _Requirements: 12.6_

- [ ] 19. Security and GDPR compliance
  - [~] 19.1 Implement GDPR data deletion pipeline
    - `DELETE /api/user/data`: set `users.deleted_at = now()` (soft delete); return 202.
    - `GET /api/cron/gdpr-hard-delete`: daily cron; hard-delete records where `deleted_at < now() - 30 days`; cascade all business data, tokens, reviews, posts, audit reports; anonymize audit_log (set `user_id = null`); notify user + Admin on completion.
    - On failure to complete within 30 days, notify user + Admin with reason and ETA.
    - _Requirements: 13.4_

  - [~] 19.2 Implement GDPR data export pipeline
    - `POST /api/user/data-export`: INSERT async export job; trigger background function that collects user profile, businesses, reviews, posts, keywords, audit reports, subscription history into JSON bundle; upload to Vercel Blob (48-hour link); notify user on completion.
    - SLA: complete within 72 hours; notify user + Admin on delay.
    - _Requirements: 13.5_

  - [~] 19.3 Verify TLS and secure transport configuration
    - Add `lib/security/transport.ts`: verify Prisma connection string includes `?sslmode=require`; document n8n TLS configuration (Nginx/Caddy reverse proxy config snippet); add test asserting HTTPS enforcement on all API calls.
    - _Requirements: 13.2_

  - [~] 19.4 Build security settings UI
    - `app/dashboard/account/security/page.tsx`: "Delete My Data" button with confirmation dialog, "Export My Data" button with status tracker.
    - _Requirements: 13.4, 13.5_

- [ ] 20. Admin panel
  - [~] 20.1 Implement admin user management APIs
    - `GET /api/admin/users`: list all users (paginated) with role, plan, subscription status — Admin only.
    - `PATCH /api/admin/users/:userId/role`: update `users.role`; INSERT `ROLE_CHANGE` audit log.
    - `POST /api/admin/users/:userId/lock`: set `locked_until = now() + 30min`; INSERT `ADMIN_ACTION` audit log.
    - _Requirements: 13.6, 13.7, 12.1_

  - [~] 20.2 Implement admin audit log API
    - `GET /api/admin/audit-log?userId=&businessId=&from=&to=`: paginated, read-only, Admin only. No UPDATE or DELETE on `audit_log` table permitted by DB user.
    - _Requirements: 13.3, 13.7_

  - [~] 20.3 Build admin panel UI
    - `app/admin/page.tsx`: user table with role-change dropdown, lock button, subscription badge.
    - `app/admin/audit-log/page.tsx`: filterable, paginated audit log viewer (read-only).
    - _Requirements: 13.3, 13.6, 13.7_

- [~] 21. Checkpoint — security, GDPR, and admin
  - Ensure all tests pass, verify audit log INSERT-only constraint, confirm GDPR soft-delete and export pipelines execute without errors in test environment. Ask the user if questions arise.

- [ ] 22. Property-based tests for remaining correctness properties
  - [ ]* 22.1 Write property test for scheduling lead-time (standalone validation, if not already covered in task 11.2)
    - Verify `validateScheduledAt(scheduledAt, now)` rejects values within 5 min or beyond 1 year using fast-check arbitrary dates.
    - **Validates: Requirements 6.2**

  - [ ]* 22.2 Write integration property tests for RBAC across all API routes
    - Use fast-check to generate `(action, role)` pairs; for every pair where role lacks permission, assert 403 is returned and DB state is unchanged.
    - **Validates: Requirements 1.8, 12.1**

  - [ ]* 22.3 Write property test for plan limit rejection across all plan-gated actions
    - Generate `(plan, action, requestCount)` tuples; assert that for any count exceeding the plan limit, all excess requests are rejected with 403 and the resource count equals the limit exactly.
    - **Validates: Requirements 12.2, 12.3, 12.4, 12.6**

- [ ] 23. Final integration wiring and end-to-end validation
  - [~] 23.1 Wire all SSE channels and polling hooks
    - Ensure all `GET /api/sse/:jobId` channels emit correct events for audit, content, keyword, and agent job types.
    - Implement React Query polling fallback for environments where SSE is unavailable.
    - _Requirements: 4.4, 5.9, 8.3, 11.2_

  - [~] 23.2 Wire notification system
    - Create `lib/notifications/notify.ts`: `sendNotification(userId, type, payload)` — INSERT in-app notification record; optional email via Resend/Sendgrid.
    - Connect to agent-callback, GDPR pipeline, sync-error, and auto-reply-failed flows.
    - _Requirements: 2.6, 7.9, 11.3, 13.4, 13.5_

  - [~] 23.3 Implement white-label report branding for Agency plan
    - In PDF export generation, inject Agency name + logo when `subscription.plan === 'AGENCY'` and `agencyBrand` record exists.
    - `PATCH /api/user/agency-brand`: update agency name and logo URL.
    - _Requirements: 12.4_

  - [~] 23.4 Build main dashboard overview page
    - `app/dashboard/page.tsx`: business selector, Health Score summary card, recent reviews count, next scheduled post, latest agent run status, AI credit meter.
    - _Requirements: 3.3, 10.1_

- [~] 24. Final checkpoint — all systems
  - Run full test suite (`vitest --run`). Ensure all property-based tests pass with 100+ iterations each. Verify API health check returns 200. Ask the user if questions arise.

---

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. They are recommended for production readiness.
- Each task references specific requirements for full traceability.
- Property-based tests use `fast-check` with a minimum of 100 iterations per property as defined in the Testing Strategy.
- All internal n8n callback routes (`/api/internal/*`) require HMAC-SHA256 validation before any DB mutation.
- Token encryption (`AES-256-GCM`) must be implemented before any OAuth connect flows (tasks 3.2 is a prerequisite for tasks 6, 9, 12, 14).
- The `audit_log` table must have INSERT+SELECT-only DB grants applied in migration task 2.5 and enforced in task 3.6.
- Vercel Cron expressions and `vercel.json` configuration are required for tasks 6.3, 11.3, 19.1.
- All API responses follow the envelope pattern `{ data, error, meta }` defined in the design.

---

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3", "2.4"] },
    { "id": 2, "tasks": ["2.5"] },
    { "id": 3, "tasks": ["3.1", "3.4"] },
    { "id": 4, "tasks": ["3.2", "3.6", "3.7", "3.8"] },
    { "id": 5, "tasks": ["3.3", "3.5", "5.1"] },
    { "id": 6, "tasks": ["5.2", "6.1", "7.1"] },
    { "id": 7, "tasks": ["6.2", "7.2", "7.3", "18.1"] },
    { "id": 8, "tasks": ["6.3", "6.4", "7.4", "18.2", "18.3"] },
    { "id": 9, "tasks": ["7.5", "8.1", "11.1", "18.4"] },
    { "id": 10, "tasks": ["8.2", "8.3", "11.2", "11.3", "12.1"] },
    { "id": 11, "tasks": ["8.4", "8.5", "11.4", "11.5", "12.2", "9.1"] },
    { "id": 12, "tasks": ["9.2", "9.3", "9.4", "9.5", "12.3", "13.1"] },
    { "id": 13, "tasks": ["9.6", "12.4", "12.5", "13.2", "13.3", "14.1"] },
    { "id": 14, "tasks": ["13.4", "14.2", "16.1", "17.1"] },
    { "id": 15, "tasks": ["14.3", "14.4", "16.2", "17.2", "17.3"] },
    { "id": 16, "tasks": ["16.3", "17.4", "17.5", "19.1", "19.2"] },
    { "id": 17, "tasks": ["17.6", "19.3", "19.4", "20.1", "20.2"] },
    { "id": 18, "tasks": ["20.3", "22.1", "22.2", "22.3"] },
    { "id": 19, "tasks": ["23.1", "23.2", "23.3"] },
    { "id": 20, "tasks": ["23.4"] }
  ]
}
```
