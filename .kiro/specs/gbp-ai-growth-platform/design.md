# Design Document: GBP AI Growth Platform

## Overview

The GBP AI Growth Platform is a multi-tenant SaaS application that gives local businesses and agencies a single dashboard for Google Business Profile (GBP) optimization, AI-driven content generation, review management, keyword research, and social media scheduling. The platform is architected as a Next.js 15 full-stack application backed by PostgreSQL (via Prisma ORM), with an autonomous AI layer powered by self-hosted n8n and OpenAI GPT-5 models.

### Key Design Goals

- **Single-codebase full-stack**: Next.js 15 App Router with API Routes handles both the React frontend and all server-side logic, reducing operational complexity.
- **AI-first automation**: n8n orchestrates long-running, multi-step AI workflows (audits, weekly agent runs) outside the Next.js request cycle to avoid Vercel function timeout limits.
- **Tiered multi-tenancy**: Every database record is scoped to a `businessId` + `userId` pair, with RBAC enforced at the API route middleware layer.
- **Secure token management**: All OAuth tokens are encrypted at rest using AES-256-GCM before persistence; tokens are never exposed to the browser.
- **GDPR-ready**: Soft-delete with a 30-day hard-delete job, full data export pipeline, and an immutable append-only audit log.

---

## Architecture

### High-Level System Architecture

```mermaid
graph TB
  subgraph Browser ["Browser (Next.js 15 / React)"]
    UI[React UI Components]
    RQ[React Query Cache]
    ZS[Zustand Global State]
  end

  subgraph Vercel ["Vercel (Next.js 15)"]
    SR[Server Components / Pages]
    AR[API Routes /api/**]
    MW[Auth + RBAC Middleware]
    CJ[Cron Jobs /api/cron/**]
  end

  subgraph DB ["PostgreSQL"]
    PG[(PostgreSQL)]
    PR[Prisma ORM]
  end

  subgraph AI ["n8n Self-Hosted (AI Layer)"]
    WH[Webhook Trigger Nodes]
    SC[Scheduler Trigger Nodes]
    OAI[OpenAI GPT-5 Nodes]
    CB[Callback Webhook to Next.js]
  end

  subgraph Ext ["External APIs"]
    GBP[Google Business Profile API]
    GAuth[Google OAuth 2.0]
    META[Meta Graph API]
    MAuth[Meta OAuth 2.0]
    SERP[Keyword Data API]
  end

  UI --> SR
  UI --> RQ
  RQ --> AR
  AR --> MW
  MW --> PR
  PR --> PG
  AR --> WH
  WH --> OAI
  OAI --> CB
  CB --> AR
  SC --> OAI
  AR --> GBP
  AR --> META
  GAuth --> AR
  MAuth --> AR
  CJ --> PR
  CJ --> GBP
```

### Request Flow

1. Browser sends request → Next.js middleware validates JWT session (NextAuth.js) and checks RBAC permissions.
2. API Route handler decrypts OAuth tokens from DB as needed, calls external APIs, writes results via Prisma.
3. For long-running AI tasks: API Route enqueues work by calling n8n webhook; n8n executes asynchronously and POSTs results back to a Next.js callback endpoint.
4. Frontend polls for results or receives real-time updates via Server-Sent Events (SSE) on the callback route.

### Deployment Architecture

| Tier | Service | Notes |
|------|---------|-------|
| Frontend + API | Vercel (Next.js 15) | Edge middleware for auth; serverless API routes |
| Database | Neon (PostgreSQL) or Supabase | Connection pooling via PgBouncer; Prisma with `@prisma/adapter-neon` |
| AI Workflows | Self-hosted n8n (Docker / VPS) | Isolated from Vercel; called via HTTPS webhook |
| Background Jobs | Vercel Cron + n8n Schedules | GBP sync every 24h, review sync every 60min |
| File Storage | Vercel Blob or AWS S3 | PDF/CSV exports, profile photos |
| Secrets | Vercel Environment Variables | Encrypted token key, API keys |

---

## Components and Interfaces

### Component Responsibilities

#### 1. Auth Module (`/app/auth`, `/api/auth`)
- Implements Google OAuth 2.0 via NextAuth.js v5 with JWT strategy.
- Handles first-time onboarding: creates `User` + `Account` records, assigns default role.
- Middleware (`middleware.ts`) validates session on every protected route and enforces RBAC.

#### 2. GBP Connector (`/lib/gbp`, `/api/cron/gbp-sync`)
- Manages OAuth token lifecycle for Google Business Profile API.
- Runs scheduled syncs (insights: 24h, reviews: 60min) via Vercel Cron.
- Exposes internal service functions: `syncBusinessInfo()`, `syncReviews()`, `syncInsights()`.
- On disconnect: revokes token via Google revocation endpoint, soft-deletes synced data.

#### 3. Health Score Engine (`/lib/health-score`)
- Pure computation module — takes a `BusinessProfile` snapshot and returns a scored breakdown.
- Triggered reactively when underlying GBP data changes (post-sync webhook).
- Persists score history in `health_scores` table for 90-day trend.

#### 4. Audit Engine (`/lib/audit`, n8n workflow: `business-audit`)
- Initiates via API, delegates heavy AI work to n8n webhook.
- n8n workflow: fetch GBP data → GPT-5 analysis across 5 dimensions → competitor data fetch → GPT-5 synthesis → callback to `/api/internal/audit-callback`.
- Stores structured audit reports in `audit_reports` table.

#### 5. Content Studio (`/lib/content`, n8n workflow: `content-generation`)
- Accepts user prompt + business context, calls n8n for AI generation.
- n8n executes GPT-5 with platform-specific system prompts and character limit enforcement.
- Returns structured content object: `{ gbpPost, facebookPost, instagramCaption, hashtags, cta }`.
- Tracks `ai_credit` consumption per request.

#### 6. Scheduler (`/lib/scheduler`, `/api/scheduler`)
- Persists scheduled posts in `scheduled_posts` table with `scheduledAt`, `status`, `platforms`.
- Vercel Cron (`/api/cron/publish-scheduled`) polls every minute for due posts.
- Implements retry logic (3 attempts, exponential backoff: 30s, 60s, 120s).

#### 7. Review Manager (`/lib/reviews`, n8n workflow: `review-reply`)
- Syncs reviews from GBP API (via GBP Connector cron).
- Manual replies: POST directly to GBP API within the API route.
- AI replies: delegates to n8n for GPT-5 generation with tone instructions.
- Auto-reply: n8n cron checks for unreplied reviews every 60 minutes.

#### 8. Keyword Engine (`/lib/keywords`, n8n workflow: `keyword-research`)
- Delegates keyword research to n8n workflow that calls external SERP/keyword APIs.
- Aggregates: local keywords, long-tail, GBP-specific, competitor keywords.
- Persists results in `keyword_research` table; exports via streaming CSV download.

#### 9. Social Connector (`/lib/social`, `/api/social`)
- Manages Meta OAuth flow for Facebook Pages and Instagram Business Accounts.
- Stores encrypted Meta access tokens.
- Publishes via Facebook Graph API (`/{page-id}/feed`) and Instagram Content Publishing API (`/{ig-user-id}/media` + `/{ig-user-id}/media_publish`).
- Syncs engagement metrics (likes, comments, shares, reach) via n8n 24h schedule.

#### 10. Analytics Dashboard (`/lib/analytics`, `/app/dashboard/analytics`)
- Aggregates data from multiple tables: `health_scores`, `reviews`, `scheduled_posts`, `social_posts`, `audit_reports`.
- All queries are parameterized with `businessId` + date range filters.
- CSV/PDF export via server-side streaming.

#### 11. AI Marketing Agent (n8n workflow: `marketing-agent-weekly`)
- Triggered by n8n weekly cron schedule (per business).
- Executes sequential steps: audit → keyword discovery → content generation → performance delta.
- Writes results back via callback; records all actions in `audit_log`.

#### 12. RBAC Middleware (`/middleware.ts`, `/lib/rbac`)
- Every API route checks `session.user.role` against a permissions matrix.
- Subscription plan limits checked in service layer before expensive operations.
- Returns HTTP 403 with structured error for unauthorized actions.

---

## Data Models

### Entity Relationship Overview

```mermaid
erDiagram
  USER ||--o{ ACCOUNT : "has"
  USER ||--o{ BUSINESS_PROFILE : "owns"
  USER ||--|| SUBSCRIPTION : "has"
  BUSINESS_PROFILE ||--o{ GBP_CONNECTION : "has"
  BUSINESS_PROFILE ||--o{ HEALTH_SCORE : "has many"
  BUSINESS_PROFILE ||--o{ REVIEW : "has many"
  BUSINESS_PROFILE ||--o{ SCHEDULED_POST : "has many"
  BUSINESS_PROFILE ||--o{ AUDIT_REPORT : "has many"
  BUSINESS_PROFILE ||--o{ KEYWORD_RESEARCH : "has many"
  BUSINESS_PROFILE ||--o{ SOCIAL_CONNECTION : "has many"
  BUSINESS_PROFILE ||--o{ AI_CREDIT_USAGE : "has many"
  SCHEDULED_POST ||--o{ POST_PUBLICATION : "results in"
  AUDIT_LOG }o--|| USER : "references"
  AGENCY }o--o{ USER : "manages team"
```

### Database Schema

#### `users`
```sql
id            UUID PRIMARY KEY DEFAULT gen_random_uuid()
email         TEXT NOT NULL UNIQUE
name          TEXT
image         TEXT
role          TEXT NOT NULL DEFAULT 'BUSINESS_OWNER'  -- BUSINESS_OWNER | AGENCY | ADMIN
timezone      TEXT NOT NULL DEFAULT 'UTC'
onboarded     BOOLEAN NOT NULL DEFAULT FALSE
deleted_at    TIMESTAMPTZ                              -- soft delete (GDPR)
created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `accounts` (NextAuth OAuth accounts)
```sql
id                    UUID PRIMARY KEY DEFAULT gen_random_uuid()
user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE
provider              TEXT NOT NULL                    -- 'google'
provider_account_id   TEXT NOT NULL
access_token_enc      TEXT                             -- AES-256-GCM encrypted
refresh_token_enc     TEXT                             -- AES-256-GCM encrypted
token_expiry          TIMESTAMPTZ
scope                 TEXT
created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
UNIQUE(provider, provider_account_id)
```

#### `subscriptions`
```sql
id              UUID PRIMARY KEY DEFAULT gen_random_uuid()
user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE
plan            TEXT NOT NULL DEFAULT 'FREE'           -- FREE | PRO | AGENCY
status          TEXT NOT NULL DEFAULT 'ACTIVE'         -- ACTIVE | CANCELLED | PAST_DUE
ai_credits_used INT NOT NULL DEFAULT 0
ai_credits_max  INT NOT NULL DEFAULT 10
billing_cycle_start TIMESTAMPTZ NOT NULL DEFAULT now()
created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `business_profiles`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
owner_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE
agency_id        UUID REFERENCES users(id)             -- set if managed by agency
name             TEXT
address          TEXT
phone            TEXT
website_url      TEXT
category         TEXT
description      TEXT
business_hours   JSONB                                  -- { mon: {open,close}, ... }
photos           JSONB                                  -- [{ url, type, updatedAt }]
is_active        BOOLEAN NOT NULL DEFAULT TRUE
agent_enabled    BOOLEAN NOT NULL DEFAULT FALSE
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `gbp_connections`
```sql
id                  UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id         UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE UNIQUE
gbp_location_id     TEXT NOT NULL                      -- Google location resource name
access_token_enc    TEXT NOT NULL
refresh_token_enc   TEXT NOT NULL
token_expiry        TIMESTAMPTZ
scopes              TEXT[]
last_synced_at      TIMESTAMPTZ
sync_status         TEXT NOT NULL DEFAULT 'PENDING'    -- PENDING | OK | ERROR
sync_error          TEXT
created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `health_scores`
```sql
id                  UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id         UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
score               INT NOT NULL CHECK (score BETWEEN 0 AND 100)
profile_completeness_score  INT
review_score                INT
photo_score                 INT
post_frequency_score        INT
keyword_presence_score      INT
local_seo_score             INT
factor_breakdown    JSONB                              -- detailed sub-scores + weights
recommendations     JSONB                              -- [{ title, impact, factor }]
computed_at         TIMESTAMPTZ NOT NULL DEFAULT now()

INDEX idx_health_scores_business_computed (business_id, computed_at DESC)
```

#### `reviews`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
gbp_review_id    TEXT NOT NULL UNIQUE
reviewer_name    TEXT
star_rating      INT NOT NULL CHECK (star_rating BETWEEN 1 AND 5)
review_text      TEXT
review_date      TIMESTAMPTZ NOT NULL
reply_text       TEXT
reply_date       TIMESTAMPTZ
reply_status     TEXT NOT NULL DEFAULT 'UNREPLIED'   -- UNREPLIED | REPLIED | AUTO_REPLY_FAILED
auto_reply_enabled BOOLEAN NOT NULL DEFAULT FALSE
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()

INDEX idx_reviews_business_date (business_id, review_date DESC)
INDEX idx_reviews_reply_status  (business_id, reply_status)
```

#### `scheduled_posts`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
title            TEXT
body_text        TEXT NOT NULL
platforms        TEXT[] NOT NULL                      -- ['GBP','FACEBOOK','INSTAGRAM']
scheduled_at     TIMESTAMPTZ NOT NULL
status           TEXT NOT NULL DEFAULT 'DRAFT'        -- DRAFT | SCHEDULED | PUBLISHING | PUBLISHED | FAILED
retry_count      INT NOT NULL DEFAULT 0
last_error       TEXT
metadata         JSONB                                 -- hashtags, cta, image_url
created_by       UUID NOT NULL REFERENCES users(id)
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()

INDEX idx_scheduled_posts_status_time (status, scheduled_at) WHERE status = 'SCHEDULED'
```

#### `post_publications`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
post_id          UUID NOT NULL REFERENCES scheduled_posts(id) ON DELETE CASCADE
platform         TEXT NOT NULL                        -- GBP | FACEBOOK | INSTAGRAM
platform_post_id TEXT
published_at     TIMESTAMPTZ NOT NULL
status           TEXT NOT NULL                        -- SUCCESS | FAILED
error_message    TEXT
likes_count      INT NOT NULL DEFAULT 0
comments_count   INT NOT NULL DEFAULT 0
shares_count     INT NOT NULL DEFAULT 0
reach_count      INT NOT NULL DEFAULT 0
metrics_synced_at TIMESTAMPTZ
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `audit_reports`
```sql
id                  UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id         UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
triggered_by        UUID NOT NULL REFERENCES users(id)
trigger_type        TEXT NOT NULL DEFAULT 'MANUAL'    -- MANUAL | AGENT
status              TEXT NOT NULL DEFAULT 'PENDING'   -- PENDING | PROCESSING | COMPLETED | FAILED | TIMEOUT
summary             TEXT
profile_quality_score       INT
seo_strength_score          INT
reputation_score            INT
activity_level_score        INT
competitor_position_score   INT
findings            JSONB                              -- [{ dimension, finding, impact }]
action_items        JSONB                              -- [{ title, description, scoreImpact }]
competitor_data     JSONB
n8n_execution_id    TEXT
expires_at          TIMESTAMPTZ NOT NULL               -- 12 months from created_at
created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
completed_at        TIMESTAMPTZ

INDEX idx_audit_reports_business_created (business_id, created_at DESC)
```

#### `keyword_research`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
triggered_by     UUID NOT NULL REFERENCES users(id)
status           TEXT NOT NULL DEFAULT 'PENDING'
keywords         JSONB                                -- [{ keyword, intent, difficulty, volume, type }]
n8n_execution_id TEXT
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
```

#### `business_keywords`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
keyword          TEXT NOT NULL
intent           TEXT                                 -- informational | navigational | transactional | local
difficulty_score INT
monthly_volume   INT
added_by         UUID REFERENCES users(id)
is_primary       BOOLEAN NOT NULL DEFAULT FALSE
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()

UNIQUE(business_id, keyword)
```

#### `social_connections`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
platform         TEXT NOT NULL                        -- FACEBOOK | INSTAGRAM
platform_page_id TEXT NOT NULL
page_name        TEXT
page_image_url   TEXT
access_token_enc TEXT NOT NULL
token_expiry     TIMESTAMPTZ
status           TEXT NOT NULL DEFAULT 'CONNECTED'    -- CONNECTED | DISCONNECTED | EXPIRED
last_synced_at   TIMESTAMPTZ
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()

UNIQUE(business_id, platform)
```

#### `ai_credit_usage`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
user_id          UUID NOT NULL REFERENCES users(id)
business_id      UUID NOT NULL REFERENCES business_profiles(id)
action_type      TEXT NOT NULL                        -- CONTENT_GEN | AUDIT | REVIEW_REPLY | KEYWORD_RESEARCH | AGENT_RUN
credits_used     INT NOT NULL DEFAULT 1
n8n_execution_id TEXT
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()

INDEX idx_ai_credit_usage_user_month (user_id, created_at)
```

#### `audit_log`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
user_id          UUID REFERENCES users(id)            -- NULL for system actions
business_id      UUID REFERENCES business_profiles(id)
action           TEXT NOT NULL                        -- SIGN_IN | SIGN_OUT | TOKEN_REFRESH | ROLE_CHANGE | SUBSCRIPTION_CHANGE | DATA_EXPORT | DATA_DELETE | REVIEW_REPLY | AUTO_REPLY_TOGGLE | POST_PUBLISH | AGENT_ACTION | ADMIN_ACTION
resource_type    TEXT
resource_id      TEXT
metadata         JSONB                                -- e.g. { ip, previousPlan, newPlan }
ip_address       INET
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()  -- immutable: no UPDATE on this table

INDEX idx_audit_log_user_created  (user_id, created_at DESC)
INDEX idx_audit_log_business_created (business_id, created_at DESC)
```

#### `agent_runs`
```sql
id               UUID PRIMARY KEY DEFAULT gen_random_uuid()
business_id      UUID NOT NULL REFERENCES business_profiles(id) ON DELETE CASCADE
status           TEXT NOT NULL DEFAULT 'PENDING'      -- PENDING | RUNNING | COMPLETED | PARTIAL | FAILED
week_start       DATE NOT NULL
audit_report_id  UUID REFERENCES audit_reports(id)
keywords_found   INT
content_pieces   INT
health_score_delta INT
skipped_steps    JSONB                                -- [{ step, error }]
summary          TEXT
n8n_execution_id TEXT
started_at       TIMESTAMPTZ
completed_at     TIMESTAMPTZ
created_at       TIMESTAMPTZ NOT NULL DEFAULT now()

UNIQUE(business_id, week_start)
```

---

## API Design

All API routes live under `/api/` and follow RESTful conventions. Every route is protected by the NextAuth middleware. Responses follow the envelope pattern: `{ data, error, meta }`.

### Authentication

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/auth/signin` | Redirect to Google OAuth | Public |
| GET | `/api/auth/callback/google` | OAuth callback handler | Public |
| POST | `/api/auth/signout` | Invalidate session | Any |

### Business Profiles

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/businesses` | List user's businesses | Any |
| POST | `/api/businesses` | Create business profile | Any |
| GET | `/api/businesses/:id` | Get business details | Owner/Agency/Admin |
| PATCH | `/api/businesses/:id` | Update business info | Owner/Agency/Admin |
| DELETE | `/api/businesses/:id` | Disconnect and delete | Owner/Admin |

### GBP Connection

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/gbp/connect` | Initiate GBP OAuth | Owner/Agency |
| GET | `/api/businesses/:id/gbp/callback` | GBP OAuth callback | Owner/Agency |
| POST | `/api/businesses/:id/gbp/disconnect` | Revoke + remove GBP | Owner/Agency/Admin |
| GET | `/api/businesses/:id/gbp/sync-status` | Last sync info | Owner/Agency/Admin |
| POST | `/api/businesses/:id/gbp/sync` | Trigger manual sync | Owner/Agency/Admin |

### Health Score

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/businesses/:id/health-score` | Current score + breakdown | Owner/Agency/Admin |
| GET | `/api/businesses/:id/health-score/history` | 90-day trend | Owner/Agency/Admin |

### Audit

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/audits` | Trigger new audit | Owner/Agency/Admin |
| GET | `/api/businesses/:id/audits` | List audit reports | Owner/Agency/Admin |
| GET | `/api/businesses/:id/audits/:auditId` | Get audit report | Owner/Agency/Admin |
| POST | `/api/internal/audit-callback` | n8n result callback (internal, HMAC-signed) | System |

### Content Studio

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/content/generate` | Generate AI content | Owner/Agency |
| POST | `/api/businesses/:id/content/regenerate` | Regenerate specific type | Owner/Agency |
| GET | `/api/businesses/:id/content/drafts` | List drafts | Owner/Agency/Admin |
| PATCH | `/api/businesses/:id/content/drafts/:draftId` | Update draft | Owner/Agency |
| DELETE | `/api/businesses/:id/content/drafts/:draftId` | Delete draft | Owner/Agency |
| POST | `/api/internal/content-callback` | n8n result callback | System |

### Scheduler

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/posts` | Save draft or schedule post | Owner/Agency |
| GET | `/api/businesses/:id/posts` | List posts (with status filter) | Owner/Agency/Admin |
| PATCH | `/api/businesses/:id/posts/:postId` | Edit scheduled post | Owner/Agency |
| DELETE | `/api/businesses/:id/posts/:postId` | Delete post | Owner/Agency |
| POST | `/api/businesses/:id/posts/:postId/publish` | Immediate publish | Owner/Agency |
| GET | `/api/cron/publish-scheduled` | Cron: process due posts | System (Vercel Cron) |

### Reviews

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/businesses/:id/reviews` | List reviews (with filters) | Owner/Agency/Admin |
| POST | `/api/businesses/:id/reviews/:reviewId/reply` | Submit manual reply | Owner/Agency |
| POST | `/api/businesses/:id/reviews/:reviewId/ai-reply` | Generate AI reply | Owner/Agency |
| PATCH | `/api/businesses/:id/reviews/auto-reply` | Toggle auto-reply | Owner/Agency/Admin |
| POST | `/api/internal/review-reply-callback` | n8n AI reply callback | System |

### Keywords

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/keywords/research` | Trigger keyword research | Owner/Agency |
| GET | `/api/businesses/:id/keywords/research/:researchId` | Get research results | Owner/Agency/Admin |
| GET | `/api/businesses/:id/keywords` | List saved keywords | Owner/Agency/Admin |
| POST | `/api/businesses/:id/keywords` | Add keywords to profile | Owner/Agency |
| DELETE | `/api/businesses/:id/keywords/:keywordId` | Remove keyword | Owner/Agency |
| GET | `/api/businesses/:id/keywords/export` | Export CSV | Owner/Agency/Admin |
| POST | `/api/internal/keyword-callback` | n8n result callback | System |

### Social Media

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| POST | `/api/businesses/:id/social/facebook/connect` | Initiate Meta OAuth | Owner/Agency |
| GET | `/api/businesses/:id/social/facebook/callback` | Meta OAuth callback | Owner/Agency |
| POST | `/api/businesses/:id/social/instagram/connect` | Connect IG via FB page | Owner/Agency |
| POST | `/api/businesses/:id/social/:platform/disconnect` | Revoke token | Owner/Agency/Admin |
| GET | `/api/businesses/:id/social` | List connections | Owner/Agency/Admin |

### Analytics

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/businesses/:id/analytics` | Aggregated metrics | Owner/Agency/Admin |
| GET | `/api/analytics/agency` | Cross-business aggregate | Agency/Admin |
| GET | `/api/businesses/:id/analytics/export` | CSV/PDF export | Owner/Agency/Admin |

### AI Marketing Agent

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| PATCH | `/api/businesses/:id/agent` | Enable/disable agent | Owner/Agency/Admin |
| GET | `/api/businesses/:id/agent/runs` | List agent run history | Owner/Agency/Admin |
| GET | `/api/businesses/:id/agent/runs/:runId` | Get run summary | Owner/Agency/Admin |
| POST | `/api/internal/agent-callback` | n8n workflow callback | System |

### Admin

| Method | Path | Description | Req. Role |
|--------|------|-------------|-----------|
| GET | `/api/admin/users` | List all users | Admin |
| PATCH | `/api/admin/users/:userId/role` | Change user role | Admin |
| GET | `/api/admin/audit-log` | View audit log | Admin |
| POST | `/api/admin/users/:userId/lock` | Lock account | Admin |

### Internal Callback Security

All `/api/internal/*` routes validate an HMAC-SHA256 signature in the `X-N8N-Signature` header, computed using a shared secret stored in environment variables. Requests without a valid signature return HTTP 401.

---

## AI Workflow Design (n8n Integration)

### Integration Pattern

Next.js → n8n communication is fully asynchronous:

1. API Route generates a unique `jobId` (UUID), saves a pending record to DB, then POST to n8n webhook URL with payload `{ jobId, businessId, ...params }`.
2. API Route immediately returns `202 Accepted` with `{ jobId }` to the client.
3. Client polls `GET /api/.../status/:jobId` or subscribes to SSE at `GET /api/sse/:jobId`.
4. n8n workflow executes, then POST to Next.js callback route with `{ jobId, result }` signed with HMAC.
5. Callback route writes result to DB and broadcasts completion via SSE.

```mermaid
sequenceDiagram
  participant C as Client
  participant API as Next.js API
  participant DB as PostgreSQL
  participant N8N as n8n
  participant OAI as OpenAI GPT-5

  C->>API: POST /api/businesses/:id/audits
  API->>DB: INSERT audit_report (PENDING)
  API->>N8N: POST /webhook/business-audit {jobId, businessId}
  API-->>C: 202 { jobId }
  C->>API: GET /api/sse/:jobId (SSE)
  N8N->>OAI: Analyze 5 dimensions
  OAI-->>N8N: Analysis results
  N8N->>API: POST /api/internal/audit-callback {jobId, result}
  API->>DB: UPDATE audit_report (COMPLETED)
  API-->>C: SSE event: audit_complete
```

### n8n Workflow Definitions

#### Workflow 1: `business-audit`
**Trigger**: Webhook (POST from Next.js)
**Steps**:
1. Webhook receives `{ jobId, businessId, gbpData }`
2. HTTP Request → Fetch competitor GBP data (Google Places API or SERP)
3. OpenAI GPT-5: Profile Quality analysis (system prompt with scoring rubric)
4. OpenAI GPT-5: SEO Strength analysis
5. OpenAI GPT-5: Reputation analysis
6. OpenAI GPT-5: Activity Level analysis
7. OpenAI GPT-5: Competitor Position synthesis
8. Merge Node: Combine all dimension scores
9. OpenAI GPT-5: Generate prioritized action items
10. HTTP Request (Respond to Webhook): POST result to `/api/internal/audit-callback`
**Timeout**: 60 seconds; n8n sends partial result if timeout approaches.

#### Workflow 2: `content-generation`
**Trigger**: Webhook (POST from Next.js)
**Steps**:
1. Webhook receives `{ jobId, businessId, prompt, businessContext, contentTypes }`
2. OpenAI GPT-5: Generate GBP post (system prompt enforces ≤1,500 chars, keyword injection)
3. OpenAI GPT-5: Generate Facebook post (≤63,206 chars)
4. OpenAI GPT-5: Generate Instagram caption (≤2,200 chars)
5. OpenAI GPT-5: Generate hashtag set (up to 30)
6. OpenAI GPT-5: Generate CTA (≤150 chars)
7. Code Node: Validate character limits; truncate if exceeded
8. HTTP Request: POST result to `/api/internal/content-callback`

#### Workflow 3: `review-reply`
**Trigger**: Webhook (POST from Next.js) or Cron (every 60 min for auto-reply)
**Steps**:
1. Trigger receives `{ jobId, businessId, reviewId, starRating, reviewText, businessName, isAutoReply }`
2. Code Node: Select tone instruction based on `starRating` (positive ≥4, empathetic ≤3)
3. OpenAI GPT-5: Generate reply (system prompt includes: business name, tone, Google guidelines)
4. Code Node: Validate ≤4,096 chars; check for prohibited content
5. If auto-reply: HTTP Request → POST reply to GBP API directly from n8n
6. HTTP Request: POST result to `/api/internal/review-reply-callback`

#### Workflow 4: `keyword-research`
**Trigger**: Webhook (POST from Next.js)
**Steps**:
1. Webhook receives `{ jobId, businessId, category, location, existingKeywords }`
2. HTTP Request → External keyword API (e.g., DataForSEO, SerpAPI) for base keywords
3. HTTP Request → Competitor keyword fetch
4. OpenAI GPT-5: Generate GBP-specific and long-tail variations
5. Code Node: Deduplicate, classify intent, format output (max 100 keywords, min 20)
6. HTTP Request: POST result to `/api/internal/keyword-callback`

#### Workflow 5: `marketing-agent-weekly`
**Trigger**: n8n Cron Schedule (every Monday 09:00 business-local time)
**Steps**:
1. Code Node: Fetch list of businesses with `agent_enabled = TRUE` from DB via HTTP
2. For each business (SplitInBatches node):
   a. Execute `business-audit` sub-workflow
   b. Execute `keyword-research` sub-workflow
   c. Execute `content-generation` sub-workflow (3–10 pieces)
   d. Code Node: Compute Health Score delta vs previous week
   e. Code Node: Identify high-opportunity keywords (volume +20% or difficulty -15%)
   f. HTTP Request → Write `agent_run` record via `/api/internal/agent-callback`
   g. HTTP Request → Trigger notification to User
3. Code Node: Log all actions to audit_log via Next.js internal API

#### Workflow 6: `engagement-sync`
**Trigger**: n8n Cron Schedule (every 24 hours)
**Steps**:
1. HTTP Request: Fetch list of recent publications (last 7 days) from Next.js API
2. For each publication: HTTP Request → Meta Graph API for likes, comments, shares, reach
3. HTTP Request: PATCH `/api/internal/engagement-sync` with updated metrics

### n8n Security Configuration
- n8n instance is NOT publicly accessible; only Vercel's egress IPs are allowlisted.
- All n8n webhook URLs include a unique path token (UUID).
- All callbacks to Next.js include `X-N8N-Signature: hmac-sha256=<signature>`.
- n8n credentials (OpenAI key, GBP tokens) stored in n8n's encrypted credential store.

---

## External Integrations

### Google Business Profile API

**Base URL**: `https://mybusinessbusinessinformation.googleapis.com/v1/` (Business Info)
**Reviews**: `https://mybusiness.googleapis.com/v4/accounts/{accountId}/locations/{locationId}/reviews`
**Performance**: `https://businessprofileperformance.googleapis.com/v1/`

**OAuth Scopes Requested**:
```
https://www.googleapis.com/auth/business.manage
```

**Key Endpoints Used**:

| Operation | Endpoint |
|-----------|----------|
| List locations | `GET /v1/accounts/{account}/locations` |
| Get location | `GET /v1/locations/{locationId}` |
| List reviews | `GET /v4/accounts/{account}/locations/{location}/reviews` |
| Reply to review | `PUT /v4/accounts/{account}/locations/{location}/reviews/{reviewId}/reply` |
| Get insights | `POST /v1/locations:getDailyMetrics` |
| Create GBP post | `POST /v4/accounts/{account}/locations/{location}/localPosts` |

**Token Management**:
- Google refresh tokens are encrypted with AES-256-GCM before storage.
- On API call: decrypt token in-memory, use, discard.
- If access token expired: refresh via `https://oauth2.googleapis.com/token`, re-encrypt and persist.

### Meta Graph API

**Base URL**: `https://graph.facebook.com/v18.0/`

**OAuth Scopes Requested** (Facebook Page):
```
pages_manage_posts, pages_read_engagement, pages_show_list, pages_read_user_content
```

**OAuth Scopes Requested** (Instagram Business):
```
instagram_basic, instagram_content_publish, instagram_manage_insights
```

**Key Endpoints Used**:

| Operation | Endpoint |
|-----------|----------|
| Publish Facebook post | `POST /{page-id}/feed` |
| Get page insights | `GET /{page-id}/insights` |
| Create IG media container | `POST /{ig-user-id}/media` |
| Publish IG media | `POST /{ig-user-id}/media_publish` |
| Get IG media insights | `GET /{ig-media-id}/insights` |

**Instagram Publishing Flow** (two-step):
1. `POST /{ig-user-id}/media` → returns `{ id: containerId }`
2. Poll `GET /{containerId}?fields=status_code` until `FINISHED`
3. `POST /{ig-user-id}/media_publish { creation_id: containerId }` → publishes post

**API Limits**:
- Instagram: 50 published posts per 24-hour rolling window
- Facebook: Standard Graph API rate limits apply (200 calls/hour/user)

### Google OAuth 2.0 (Authentication)

Implemented via **NextAuth.js v5** with the Google provider:
- `NEXTAUTH_SECRET`: Used to sign JWTs and encrypt session cookies.
- Session strategy: `jwt` (stateless; no session table needed).
- JWT payload includes: `userId`, `role`, `subscriptionPlan`.
- Callback: `signIn` callback creates/updates user record; `jwt` callback attaches role + plan.

### Keyword Data API

Integration with a third-party keyword data provider (e.g., DataForSEO or SerpAPI):
- Called exclusively from n8n keyword-research workflow.
- API key stored in n8n credential store.
- Fallback: If external API returns fewer than 10 results, GPT-5 generates additional suggestions from business context.

---

## Security Architecture

### Authentication and Session Security

```
Browser ──HTTPS──> Vercel Edge Middleware
                        │
                        ├─ Validate JWT (NextAuth secret)
                        ├─ Check session expiry
                        ├─ Attach user context (userId, role, plan)
                        └──> API Route Handler
                                  │
                                  ├─ RBAC permission check
                                  ├─ Business ownership check (userId = owner_id OR agency_id)
                                  └──> Service Layer → Prisma → DB
```

### Token Encryption

All OAuth tokens (Google + Meta) are encrypted before persisting:
```
plaintext_token
    → AES-256-GCM(key: TOKEN_ENCRYPTION_KEY env var, iv: random 12 bytes)
    → base64(iv + authTag + ciphertext)
    → stored in DB column *_enc
```
Decryption reverses this process in-memory only.

### Rate Limiting and Brute Force Protection

- Implemented via middleware using a Redis-backed sliding window counter (or Upstash Redis on Vercel).
- Auth endpoint: 10 attempts per IP per 15 minutes.
- Account lockout: 100 failed auth attempts in 60 minutes → 30-minute lock + Admin alert.
- General API: 100 requests per minute per user for standard endpoints.

### RBAC Permissions Matrix

| Action | Business Owner | Agency | Admin |
|--------|----------------|--------|-------|
| View own business | ✓ | ✓ | ✓ |
| Connect GBP (1 business) | ✓ (Free/Pro) | — | ✓ |
| Connect GBP (up to 50) | — | ✓ | ✓ |
| Trigger audit (1/30d) | ✓ (Free) | — | ✓ |
| Trigger audit (unlimited) | ✓ (Pro) | ✓ | ✓ |
| Generate AI content | ✓ | ✓ | ✓ |
| Reply to reviews | ✓ | ✓ | ✓ |
| Toggle auto-reply | ✓ | ✓ | ✓ |
| Manage team members | — | ✓ | ✓ |
| White-label reports | — | ✓ (Agency) | ✓ |
| View all users | — | — | ✓ |
| Change user roles | — | — | ✓ |
| Lock accounts | — | — | ✓ |
| View audit log | — | — | ✓ |
| Change subscription | Self only | Self only | Any |

### GDPR Compliance

**Data Deletion (Article 17)**:
- `DELETE /api/user/data` → sets `users.deleted_at = now()` (soft delete).
- Background cron (`/api/cron/gdpr-hard-delete`) runs daily, hard-deletes records where `deleted_at < now() - 30 days`.
- Cascades: all business data, tokens, reviews, posts, audit reports deleted.
- Audit log entries are anonymized (userId set to null) rather than deleted.

**Data Export (Article 20)**:
- `POST /api/user/data-export` → triggers async export job.
- Collects: user profile, businesses, reviews, posts, keywords, audit reports, subscription history.
- Outputs JSON bundle as Vercel Blob download link, valid 48 hours.
- SLA: 72 hours maximum; notification sent on completion or delay.

### Audit Log

- The `audit_log` table has no `UPDATE` or `DELETE` grants for the application DB user.
- Application DB user (`app_user`) has `INSERT` + `SELECT` only on `audit_log`.
- Admin UI shows read-only view; exports available to Admin role only.

### TLS and Transport Security

- All Vercel deployments enforce HTTPS (TLS 1.2+) automatically.
- n8n instance runs behind HTTPS with TLS 1.2+ enforced at the reverse proxy (Nginx/Caddy).
- Internal Next.js → n8n calls use HTTPS with certificate validation enabled.
- Database connections use SSL (`?sslmode=require` in Prisma connection string).

---

## Data Flow Diagrams

### GBP Sync Data Flow

```mermaid
sequenceDiagram
  participant VC as Vercel Cron
  participant API as Next.js API
  participant DB as PostgreSQL
  participant GBP as GBP API

  VC->>API: GET /api/cron/gbp-sync
  API->>DB: SELECT businesses with active GBP connections
  loop For each business
    API->>DB: SELECT gbp_connections (decrypt token)
    API->>GBP: GET /v1/locations/{id} (business info)
    API->>GBP: GET /v4/reviews?pageSize=50
    API->>GBP: POST /v1/locations:getDailyMetrics
    API->>DB: UPSERT business_profiles, reviews
    API->>DB: INSERT health_scores (recompute)
    API->>DB: UPDATE gbp_connections.last_synced_at
  end
  API-->>VC: 200 OK
```

### Content Generation Data Flow

```mermaid
sequenceDiagram
  participant U as User
  participant FE as React UI
  participant API as Next.js API
  participant DB as PostgreSQL
  participant N8N as n8n
  participant OAI as OpenAI GPT-5

  U->>FE: Enter prompt + click Generate
  FE->>API: POST /api/businesses/:id/content/generate
  API->>DB: Check AI credit limit
  API->>DB: INSERT content_draft (PENDING, jobId)
  API->>N8N: POST /webhook/content-generation {jobId, prompt, businessContext}
  API-->>FE: 202 { jobId }
  FE->>API: GET /api/sse/:jobId (SSE open)
  N8N->>OAI: GPT-5 parallel: gbpPost, fbPost, igCaption, hashtags, cta
  OAI-->>N8N: Generated content
  N8N->>API: POST /api/internal/content-callback {jobId, content}
  API->>DB: UPDATE content_draft (COMPLETED, content)
  API->>DB: INCREMENT ai_credit_usage
  API-->>FE: SSE: content_ready {content}
  FE->>U: Display generated content
```

### Review Auto-Reply Data Flow

```mermaid
sequenceDiagram
  participant CRON as n8n Cron (60min)
  participant N8N as n8n Workflow
  participant API as Next.js API
  participant DB as PostgreSQL
  participant OAI as OpenAI GPT-5
  participant GBP as GBP API

  CRON->>N8N: Trigger auto-reply check
  N8N->>API: GET /api/internal/pending-auto-replies
  API->>DB: SELECT reviews WHERE reply_status=UNREPLIED AND auto_reply_enabled=TRUE
  API-->>N8N: [{ reviewId, reviewText, starRating, businessName }]
  loop For each review
    N8N->>OAI: Generate reply (tone based on starRating)
    OAI-->>N8N: Reply text
    N8N->>GBP: PUT /reviews/{reviewId}/reply
    GBP-->>N8N: Success / Error
    N8N->>API: POST /api/internal/review-reply-callback {reviewId, status}
    API->>DB: UPDATE reviews.reply_status
  end
```

### Weekly AI Marketing Agent Data Flow

```mermaid
sequenceDiagram
  participant SC as n8n Schedule (Weekly)
  participant N8N as n8n Agent Workflow
  participant API as Next.js API
  participant DB as PostgreSQL
  participant OAI as OpenAI GPT-5

  SC->>N8N: Weekly trigger
  N8N->>API: GET /api/internal/agent-businesses
  API->>DB: SELECT businesses WHERE agent_enabled=TRUE
  API-->>N8N: [businessId list]
  loop For each business
    N8N->>N8N: Execute audit sub-workflow
    N8N->>N8N: Execute keyword-research sub-workflow
    N8N->>N8N: Execute content-generation (3-10 pieces)
    N8N->>OAI: Compute keyword recommendations
    N8N->>API: POST /api/internal/agent-callback {businessId, runSummary}
    API->>DB: INSERT agent_runs + audit_reports + keyword_research
    API->>DB: INSERT audit_log (AGENT_ACTION)
    N8N->>API: POST /api/internal/notify {userId, summary}
  end
```

---

## Error Handling

### Strategy Overview

| Layer | Error Type | Handling Strategy |
|-------|-----------|-------------------|
| API Route | Validation error | 422 Unprocessable Entity + field errors |
| API Route | Auth/RBAC | 401/403 + structured error object |
| API Route | Rate limit | 429 + `Retry-After` header |
| API Route | Internal error | 500 + opaque error ID (details logged server-side) |
| External API | GBP API error | Log error, retain stale data, notify user in dashboard |
| External API | Meta API error | Mark post as FAILED, present error reason, retain draft |
| n8n Workflow | Step failure | Retry once after 30s; log + skip + continue remaining steps |
| Scheduler | Publish failure | 3 retries with exponential backoff (30s, 60s, 120s) |
| AI Service | Unavailable | Return error to user with retry option; auto-reply queued for 30-min retry |
| GDPR deletion | Timeout | Notify user + Admin with reason + estimated completion |

### API Error Response Shape
```json
{
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "Business profile not found",
    "details": {},
    "requestId": "req_01J..."
  }
}
```

### n8n Error Recovery

Each n8n workflow wraps individual steps in an Error Workflow pattern:
- On node failure: send alert to monitoring webhook.
- Retry node: 1 retry after 30-second delay.
- On persistent failure: skip node, append to `skipped_steps[]`, continue.
- Final step always POSTs result (partial if needed) to callback URL.

---

## Testing Strategy

### Unit Testing
- **Framework**: Vitest + Testing Library (React)
- **Scope**: Health score computation logic, RBAC permission checks, token encryption/decryption, content character limit validation, scheduler retry backoff calculation.
- Focus on pure functions and service-layer modules that do not require DB or external calls.

### Property-Based Testing
- **Framework**: fast-check (TypeScript PBT library)
- **Minimum iterations**: 100 per property
- **Scope**: Identified correctness properties (see Correctness Properties section)
- **Tag format**: `Feature: gbp-ai-growth-platform, Property N: <property_text>`

### Integration Testing
- **Framework**: Vitest + Prisma test client with a dedicated test database
- **Scope**: API route handlers with real DB queries, OAuth token lifecycle, cron job execution, n8n callback handling.
- Use `msw` (Mock Service Worker) to mock external APIs (GBP, Meta, OpenAI).

### End-to-End Testing
- **Framework**: Playwright
- **Scope**: Critical user flows: Google OAuth sign-in, GBP connection, content generation, post scheduling, review reply.
- Run against a staging environment with real n8n but mocked external APIs.

### Smoke Tests
- Health check endpoint: `GET /api/health` validates DB connection, n8n reachability.
- Post-deployment: automated smoke suite verifies auth, dashboard load, and API connectivity.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Health Score Bounds

*For any* valid business profile snapshot with any combination of factor values, the computed Health Score SHALL be an integer in the closed range [0, 100].

**Validates: Requirements 3.1, 3.2**

---

### Property 2: Health Score Factor Monotonicity

*For any* two business profile snapshots A and B where every factor in B is equal to or better than the corresponding factor in A, the Health Score for B SHALL be greater than or equal to the Health Score for A.

**Validates: Requirements 3.2**

---

### Property 3: Content Character Limit Compliance

*For any* user prompt and business context, each piece of AI-generated content SHALL have a length (in characters) that does not exceed the platform limit: GBP posts ≤ 1,500, Facebook posts ≤ 63,206, Instagram captions ≤ 2,200, CTA ≤ 150.

**Validates: Requirements 5.3**

---

### Property 4: Content Regeneration Divergence

*For any* valid prompt and prior generation output, a regeneration request SHALL produce output that shares no more than 70% token overlap with the immediately preceding output for the same content type.

**Validates: Requirements 5.5**

---

### Property 5: AI Credit Limit Enforcement

*For any* user on the Free plan, the total number of AI content generation requests accepted in a calendar month SHALL NOT exceed 10. Every request beyond the limit SHALL be rejected before generation is initiated.

**Validates: Requirements 5.7, 12.2**

---

### Property 6: Scheduling Lead Time Invariant

*For any* post scheduling request, the Platform SHALL reject any scheduled time that is less than 5 minutes from the current time or more than 1 year from the current date.

**Validates: Requirements 6.2**

---

### Property 7: Scheduler Exponential Backoff

*For any* failed publish attempt, the retry delays SHALL follow the pattern [30s, 60s, 120s] (each interval doubling from the previous), and the post SHALL be marked FAILED after exactly 3 exhausted retries with no further retry attempts.

**Validates: Requirements 6.6, 6.7**

---

### Property 8: Review Reply Tone Correctness

*For any* AI-generated review reply, the tone of the reply SHALL be positive when the star rating is 4 or 5, and empathetic when the star rating is 1, 2, or 3. The reply SHALL always include the business name.

**Validates: Requirements 7.3**

---

### Property 9: Keyword Research Minimum Coverage

*For any* keyword research request, the results SHALL contain at least 20 keyword suggestions, and among any set of 100 results, there SHALL be at least 3 local keywords, 3 long-tail variations, 3 GBP-specific keywords, and 3 competitor keywords.

**Validates: Requirements 8.1, 8.4**

---

### Property 10: Token Encryption Round-Trip

*For any* OAuth token string, encrypting then decrypting using the same key SHALL produce the original token string, and the encrypted form SHALL differ from the plaintext.

**Validates: Requirements 1.6, 13.1**

---

### Property 11: RBAC Rejection Completeness

*For any* API request where the authenticated user's role does not include the required permission for the requested action, the Platform SHALL return HTTP 403 and SHALL NOT execute the action or modify any resource.

**Validates: Requirements 1.8, 12.1**

---

### Property 12: Plan Limit Rejection

*For any* action that exceeds a plan's defined limits (AI credits, business count, audit frequency), the Platform SHALL reject the action before it is executed and SHALL display an upgrade prompt. The underlying resource count SHALL remain unchanged after rejection.

**Validates: Requirements 12.2, 12.3, 12.4, 12.6**

---

### Property 13: Agent Content Validity

*For any* content piece generated by the AI Marketing Agent, the piece SHALL only be marked as "ready-to-schedule" if it contains a non-empty title, non-empty body text, and at least one target keyword.

**Validates: Requirements 11.4**

---

### Property 14: Audit Report Dimension Completeness

*For any* initiated audit where at least 2 data points are available for a dimension, that dimension SHALL NOT be marked as "Insufficient Data" and SHALL have a score in the range [0, 100].

**Validates: Requirements 4.2, 4.8**
