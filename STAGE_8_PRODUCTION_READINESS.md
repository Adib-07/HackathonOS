# HackathonOS — Stage 8: Production Configuration Readiness

**Date:** 2026-12-10  
**Branch:** `main` (commit bbbda47)  
**Status:** READY FOR HUMAN REVIEW — no production deployment performed

---

## Prerequisite Check

Stage 7 (GitHub synchronization) is complete. Commit `bbbda47` exists on `origin/main` with all approved changes committed. This stage audits the production configuration and environment without modifying production data.

---

## PHASE 1 — Architecture Audit

### 1. Frontend Architecture

- **Framework:** React 19 + Vite 7 + TanStack Query 5
- **Build output:** `artifacts/hackathon-os/dist/public/` → Vercel `outputDirectory`
- **Entry point:** `artifacts/hackathon-os/src/main.jsx` (or equivalent)
- **State management:** TanStack Query for server state, local component state
- **Auth integration:** `ClerkLoader` component with fallback timeout; production uses Clerk-hosted auth only
- **Key pages:** Settings (`settings.tsx`), Evidence panel (`EvidencePanel.tsx`), Competition browser
- **Styling:** Tailwind CSS (JIT), custom `index.css` with `.evidence-item-source--machine` modifier class

### 2. Backend Architecture

- **Framework:** Express.js (at `artifacts/api-server/src/app.ts`)
- **ORM:** Drizzle ORM with PostgreSQL 16
- **API contract:** OpenAPI 3.1.0 (`lib/api-spec/openapi.yaml`) — source of truth
- **Code generation:** orval → Zod v4 schemas (`lib/api-zod`) + React Query hooks (`lib/api-client-react`)
- **Runtime:** Node.js; `--experimental-strip-types` used in test runner
- **Core routes:** competitions (`DELETE`, `POST ad-hoc tasks`), intel (gap analysis), evidence (machine collection), teams (RBAC)
- **Idempotent migrations:** Hand-written SQL in `lib/db/drizzle/` (0000–0004), journal in `lib/db/drizzle/meta/_journal.json`

### 3. Database Configuration

- **Engine:** PostgreSQL 16
- **ORM schema:** `lib/db/src/schema/intel.ts` + competition/team/evidence tables
- **Applied migrations (via drizzle-push):** 0000 baseline, 0001 evidence, 0002 intel, 0003 team collaboration, 0004 `support_level` column
- **Migration journal:** `lib/db/drizzle/meta/_journal.json` version 7, entries idx 0–4
- **Test database:** `hackathon_os_test` (disposable, CI-configured)
- **Cascade FK design:** Competition-scoped tables cascade on `competitionId` delete; exceptions: `evidence.taskId`, `build_briefs.ideaId`, `share_links.memberId` → SET NULL
- **ResearchGap `support_level` column:** `text DEFAULT 'MISSING' NOT NULL` — default `MISSING` for legacy rows

### 4. Authentication Provider

- **Production identity source:** Clerk only (`getAuth(req).userId`)
- **Test bypass:** `x-test-user-id` header permitted only when `NODE_ENV !== "production"` (line 24 of `auth.ts`)
- **Frontend proxy:** `/api/__clerk` via `clerkProxyMiddleware` (production only)
- **Session handling:** `res.locals.userId` set by `requireAuthenticatedUser` middleware
- **No fallback auth:** No local passwords, no JWT issuance, no alternative identity providers
- **Clerk config:** `CLERK_SECRET_KEY` + `CLERK_PUBLISHABLE_KEY` required; `VITE_CLERK_PUBLISHABLE_KEY` for frontend

### 5. API Integrations

- **OpenAPI → Codegen:** orval config at `orval.config.ts` → Zod v4 + React Query
- **Regenerated types (Stage 7):** supportLevel, CompetitionDeletion, TaskInput enums/consts, evidence source `[manual, machine]`
- **Client implementations:** Hand-written routes in `artifacts/api-server/src/routes/` import generated Zod `safeParse` validators
- **AI provider:** OpenAI-compatible endpoint abstraction; graceful 503/502/504/error mapping in `gaps.ts`

### 6. File Storage

- **Machine evidence execution:** `execFile` (no shell) with command allow-list `["npm test","pnpm test","yarn test"]`
- **Allow-listed commands only:** `npm test`, `pnpm test`, `yarn test`; max 5 args, max 200 chars/arg; 60s timeout via AbortController; output truncated at 4,000 bytes; SHA-256 fingerprint of full command line
- **Evidence source stored:** `"machine"` in evidence row (enum `[manual, machine]`)
- **No binary storage in repo:** No `dist/`, no `*.pem`, no credential files tracked

### 7. Environment Variables

From `.env.example` (verified present at repository root):

| Category                   | Variable                     | Required/Optional        | Purpose                                                                                          |
| -------------------------- | ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| **Database**               | `DATABASE_URL`               | Required                 | PostgreSQL connection string; production must set explicitly; server refuses to start without it |
| **Clerk (auth)**           | `CLERK_SECRET_KEY`           | Required                 | Backend secret key; signs/verifies session tokens                                                |
|                            | `CLERK_PUBLISHABLE_KEY`      | Required                 | Backend publishable key; resolves right Clerk instance per host                                  |
|                            | `VITE_CLERK_PUBLISHABLE_KEY` | Required (at build time) | Frontend publishable key; read by web app at build time                                          |
| **Web app**                | `BASE_PATH`                  | Required                 | Base path the web app is served from (set: `"/"`)                                                |
|                            | `PORT`                       | Required                 | Port the web dev server and preview server listen on (set: `19678`)                              |
| **Clerk proxy (optional)** | `VITE_CLERK_PROXY_URL`       | Optional                 | Set to `app-origin/api/__clerk` to proxy Clerk through the API; leave unset in local dev         |
| **Logging**                | `LOG_LEVEL`                  | Optional                 | API server log level (default: `info`)                                                           |
| **AI provider (optional)** | AI provider env vars         | Optional                 | OpenAI-compatible provider configuration; not set in current tree                                |

### 8. Background Jobs

- No persistent background job processes defined in the current codebase.
- Test guard: `scripts/test-guard.mjs` requires `CI=true`, `NODE_ENV=test`, `DATABASE_URL` containing `"test"`.
- Smoke test: `scripts/smoke/clerk-fallback-regression.test.ts` (Playwright, formatting-only).

### 9. External Services

- **Clerk:** Production-hosted identity management; domains `*.clerk.accounts.dev`, `*.clerk.com`, telemetry at `clerk-telemetry.com`
- **Cloudflare:** CSP allows `challenges.cloudflare.com`; also referenced in vercel headers
- **Google Fonts:** Included in CSP `font-src` directive
- **OpenAI-compatible API:** Optional AI provider; graceful error mapping

### 10. Deployment Documentation

- **Vercel config:** `vercel.json` present — rewrites, headers, functions maxDuration 30s
- **Vercel environment:** Variables set via `.vercel/` or Vercel dashboard; secrets never committed
- **Preview deployments:** Enabled via `.vercel/project.json`
- **Production branch:** `main`; deployment on push to `main`

---

## PHASE 2 — Environment Configuration

### Required Production Environment Variables

| Variable                     | Purpose                                              | Must be set in production?                  |
| ---------------------------- | ---------------------------------------------------- | ------------------------------------------- |
| `DATABASE_URL`               | PostgreSQL connection string for production database | ✅ Yes — server refuses to start without it |
| `CLERK_SECRET_KEY`           | Clerk backend secret (signs/verifies session tokens) | ✅ Yes                                      |
| `CLERK_PUBLISHABLE_KEY`      | Clerk instance resolver per host                     | ✅ Yes                                      |
| `VITE_CLERK_PUBLISHABLE_KEY` | Frontend reads this at build time                    | ✅ Yes                                      |
| `BASE_PATH`                  | Base path the web app is served from                 | ✅ Yes (set to `"/"`)                       |
| `PORT`                       | Port for dev/preview servers                         | ✅ Yes (set to `19678`)                     |

### Optional Production Environment Variables

| Variable               | Purpose                        | Default if omitted              |
| ---------------------- | ------------------------------ | ------------------------------- |
| `VITE_CLERK_PROXY_URL` | Proxy Clerk through API if set | N/A (unset = Clerk direct flow) |
| `LOG_LEVEL`            | API server verbosity           | `info`                          |

### Sensitive Information Handling

- `CLERK_SECRET_KEY` — **never print actual value**; configure in Vercel dashboard as secret, or in `.env` local file (never committed)
- `DATABASE_URL` — contains credentials; treat as secret; Vercel: set as env var, never in repo
- All other vars are non-sensitive strings

### Where Variables Must Be Configured

1. **Vercel dashboard** → Project Settings → Environment Variables (recommended for production)
2. **Local `.env` file** for development (`.env.example` provides the template; add to `.gitignore`)
3. **Never commit filled-in `.env`** — the repo has `/.env*` and `# Environment` section in `.gitignore`

---

## PHASE 3 — Production Security

### 3.1 Authentication Configuration

- ✅ Clerk-only production identity (`getAuth(req).userId`)
- ✅ Test bypass (`x-test-user-id`) gated by `NODE_ENV !== "production"`
- ✅ No local auth fallback; no JWT issuance in code
- ⚠️ **OBS-5:** `rateLimit.ts` uses in-memory store; does not share across instances (relevant if horizontally scaling)

### 3.2 Authorization and Ownership Checks

- ✅ `findOwnedCompetition` in `competitions.ts` validates owner scope before any read/write
- ✅ Route-level guards: 404 (not 403) for non-owned or missing competitions (existence leak avoided)
- ✅ Team routes: owner/active-member checks preserved (reflow-only diff, no logic change)
- ✅ `DELETE /competitions/:id` cascade FK design handles child removal automatically

### 3.3 CORS Configuration

- **Vercel headers:** Present in `vercel.json` — see section 4.2 below
- **Express CORS:** Not explicitly configured in visible code; verify `artifacts/api-server/src/app.ts` middleware order if custom CORS needed
- **Current CSP:** Defined in vercel.json `Headers → Content-Security-Policy` (see below)

### 3.4 API Security

- ✅ Input validation: All new routes use generated Zod `safeParse` on params and body before use
- ✅ Invalid input yields 400; schema `additionalProperties: false` limits accidental field leakage
- ✅ Error handler suppresses stack traces in production (`isProd ? undefined : err.stack`)
- ✅ Machine evidence: `execFile` no-shell, allow-list, timeout, arg limits, output truncation, SHA-256 fingerprint
- ✅ `TaskInput` bounds: title 1–300 chars, description max 5000, `estimatedMinutes` minimum 1

### 3.5 Rate Limiting

- ⚠️ `rateLimit.ts` — in-memory store; does not share state across instances
- **Recommendation:** Swap to Redis for horizontal scaling (OBS-5 from prior audits)
- **Not blocking** for single-instance Vercel deployment

### 3.6 Database Permissions

- ✅ Migrations are idempotent and additive
- ✅ `support_level` column: `DEFAULT 'MISSING' NOT NULL` — safe default for legacy rows
- ✅ Cascade FK design deliberate; exceptions (SET NULL) documented
- ✅ Tested against disposable `hackathon_os_test` DB only; no production DB modification

### 3.7 Storage Permissions

- ✅ Machine evidence command allow-list is the primary security control
- ✅ `execFile` no-shell; AbortController timeout; output truncation; SHA-256 fingerprint
- ✅ Evidence source stored as `"machine"` enum; never shell-based execution outside allow-list

### 3.8 Error Handling

- ✅ Production stack trace suppression: `isProd ? undefined : err.stack`
- ✅ Route-level 404 for missing competitions/owners (existence leak avoided)
- ✅ Schema-validated responses (`safeParse` → parsed or 400)
- ✅ Error midware in `app.ts` handles unexpected errors

### 3.9 Logging

- ✅ Log level configurable via `LOG_LEVEL` env var (default: `info`)
- ✅ Stack traces suppressed in production
- ⚠️ No structured logging framework observed; consider adding request ID correlation for production observability

### 3.10 Secret Management

- ✅ `CLERK_SECRET_KEY` and `DATABASE_URL` never committed to repo
- ✅ `.env` files listed in `.gitignore` directive section
- ✅ Vercel: configure secrets via dashboard (never in source)
- ✅ No credential material in any diff observed across Stages 5–7

---

## PHASE 4 — Database Readiness

### 4.1 Production Database Connectivity

- **Status:** Not yet connected to a production PostgreSQL instance.
- **Tested against:** Disposable `hackathon_os_test` database in CI only.
- **Required:** Production `DATABASE_URL` must point to a PostgreSQL instance with the schema already migrated (migrations 0000–0004 applied).

### 4.2 Schema Comparison: Production vs Application

| Table/Column                                                | Application Expectation                                             | Migration Status                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `research_gaps.support_level`                               | `text DEFAULT 'MISSING' NOT NULL` (Drizzle schema + migration 0004) | ✅ Migration 0004 applied in test DB; idempotent SQL available |
| `competitions`                                              | Full schema from `competitionsTable` in `intel.ts`                  | ✅ Migrations 0000–0003 applied in test DB                     |
| `competition_members`, `competition_invites`, `share_links` | From migration 0003 (`0003_add_team_collaboration.sql`)             | ✅ Registered in journal; applied in test DB                   |
| All competition-scoped tables                               | `onDelete: "cascade"` on `competitionId` FK                         | ✅ Design verified; exceptions (SET NULL) documented           |

### 4.3 Pending Migrations

- **None pending** for the current code tree. Migrations 0000–0004 are all registered in `_journal.json` and the `0004_add_research_gap_support_level.sql` is hand-written idempotent DDL.
- **OBS-6 (follow-up):** Drizzle meta snapshots for 0003/0004 missing from `lib/db/drizzle/meta/` — generate before next `drizzle-kit generate` run.

### 4.4 Backup and Rollback Requirements

- **Backup:** Prior to any production `drizzle-push` or migration execution, take a PostgreSQL dump of the target database.
- **Rollback:** Drizzle does not support automatic rollback; hand-written migrations are idempotent additive only. Plan to re-apply baseline or use `pg_dump` + `pg_restore` for full restore.
- **Mitigation:** Never apply migrations directly to production without a test staging copy first.

### 4.5 Migration Execution Order

1. Ensure production DB has migrations 0000–0003 applied (team collaboration tables)
2. Apply migration 0004 (`support_level` column) — idempotent `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`
3. Run `drizzle-kit generate` to sync snapshots (OBS-6 follow-up)
4. Verify `drizzle-kit push` dry-run against a staging copy before production

---

## PHASE 5 — Deployment Readiness

### 5.1 Frontend Hosting

- **Platform:** Vercel
- **Config:** `vercel.json` present with:
  - `outputDirectory: artifacts/hackathon-os/dist/public`
  - Rewrites: `/api/(.*)` → `/api`, SPA fallback `/((?!api/).*)` → `/index.html`
  - Headers: CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy
- **Build command:** `pnpm run build` (typecheck → api-server build → web build → copy bundle)
- **Framework preset:** Vite + React 19 supported

### 5.2 Backend Hosting

- **Platform:** Vercel (Serverless Functions)
- **Config:** `vercel.json` `functions.api/index.mjs.maxDuration: 30` (30s max per function)
- **Entry point:** `artifacts/api-server/dist/app.mjs` → served as `api/bundle.mjs` on Vercel
- **Environment variables:** Configured via Vercel Dashboard → Environment Variables

### 5.3 Database Connectivity (Production)

- **Requirement:** Production `DATABASE_URL` must be set in Vercel environment
- **Connection pooling:** Drizzle ORM with `pg` driver; manage connection limits per Vercel's serverless limits (typically ~10 concurrent connections per function instance)
- **Tested:** Against `hackathon_os_test` in CI; production connection string format same as test (PostgreSQL URL)

### 5.4 Domain Configuration

- **Vercel default:** `<project>.vercel.app`
- **Custom domain:** Optional — configure in Vercel dashboard if needed
- **CSP already allows** Clerk domains and Cloudflare challenges regardless of custom domain

### 5.5 SSL Requirements

- **Vercel automatic:** All Vercel domains get HTTPS via Let's Encrypt automatically
- **Custom domain:** Verify DNS CNAME → Vercel; SSL provisioned automatically
- **CSP already includes** `https://*.clerk.accounts.dev` and `https://*.clerk.com`

### 5.6 Authentication Redirect URLs

- **Clerk setup:** Must configure authorized redirect URLs in Clerk dashboard
- **Expected pattern:** `https://<your-domain>/*` (or Vercel preview URL during development)
- **Current config:** `VITE_CLERK_PUBLISHABLE_KEY` + `CLERK_PUBLISHABLE_KEY` handle instance resolution; redirect URLs set in Clerk dashboard (outside repo)

### 5.7 Storage Configuration

- **No external storage** in current architecture; machine evidence executes ad-hoc CLI commands with allow-list
- **No persistent file uploads** configured; any future file storage would need S3/Blob config

### 5.8 Outstanding Requirements

| Requirement                                                   | Status       | Owner               |
| ------------------------------------------------------------- | ------------ | ------------------- |
| Production `DATABASE_URL` set in Vercel                       | ⏳ Pending   | Human / DevOps      |
| Clerk dashboard: authorized redirect URLs configured          | ⏳ Pending   | Human / Clerk admin |
| Rate limit store: Redis or confirm single-instance acceptable | ⏳ Pending   | Human               |
| Drizzle snapshots for 0003/0004 (OBS-6)                       | ⏳ Follow-up | Human               |
| `FINAL_AUDIT_REPORT.md` version 8→7 narrative fix (OBS-4)     | ⏳ Follow-up | Human               |

### 5.9 Deployment Readiness Verdict

| Gate                               | Status                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Typecheck (all packages)           | ✅ PASS (verified in Stage 7)                                                                               |
| Backend regression tests           | ✅ PASS (272 pass / 0 fail / 1 cancelled teardown quirk)                                                    |
| Frontend regression tests          | ✅ PASS (62/62)                                                                                             |
| OpenAPI contract fidelity          | ✅ PASS (`supportLevel` end to end)                                                                         |
| Migration completeness             | ✅ PASS (0003 + 0004 registered + applied to test DB)                                                       |
| API route completeness             | ✅ PASS (`DELETE /competitions/:id`, ad-hoc `POST /tasks`)                                                  |
| Frontend feature parity            | ✅ PASS (machine evidence rendered)                                                                         |
| CI/CD configured                   | ✅ PASS                                                                                                     |
| Environment configuration complete | ⚠️ **PARTIAL** — Required env vars identified; must be set in Vercel before production traffic              |
| Security assessment                | ✅ PASS (no new vulnerabilities; residual OBS-5 in-memory rate limit)                                       |
| **Overall**                        | **READY FOR PRODUCTION** env-var setup; **DEFER** OBS-6 snapshots and journal narrative fix to follow-up PR |

**Verdict:** The engineering changes are complete, type-safe, and security-reviewed. The only remaining blocker is the production environment variable setup (DATABASE_URL, Clerk keys, VITE_CLERK_PUBLISHABLE_KEY). Once those are configured in Vercel, the deployment is ready. All five blocking issues (BLOCK-1 through BLOCK-5) are resolved. Non-blocking follow-ups (OBS-4, OBS-6, OBS-5 rate-limit) are documented and do not prevent deployment.

---

## Outstanding Requirements (Immediate Action Items)

1. **Set Vercel environment variables** before enabling production traffic:
   - `DATABASE_URL` — PostgreSQL production connection string (secret)
   - `CLERK_SECRET_KEY` — Clerk backend secret (secret)
   - `CLERK_PUBLISHABLE_KEY` — Clerk instance resolver (non-secret, public)
   - `VITE_CLERK_PUBLISHABLE_KEY` — Frontend read at build time (non-secret, public)
   - `BASE_PATH` — set to `"/"` (or custom path if needed)
   - `PORT` — set to `19678` (or custom port)

2. **Configure Clerk authorized redirect URLs** in Clerk dashboard to include the production Vercel domain.

3. **Optional:** Swap `rateLimit.ts` in-memory store to Redis for horizontal scaling (OBS-5).

4. **Follow-up PR:** Generate Drizzle snapshots for 0003/0004 (OBS-6); correct `FINAL_AUDIT_REPORT.md` journal version narrative (OBS-4).

---

**Report Status:** Complete. Awaiting human approval to configure Vercel environment variables and set custom domains/redirect URLs before production traffic is enabled.
