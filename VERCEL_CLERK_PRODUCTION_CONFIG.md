# HackathonOS — Vercel & Clerk Production Configuration

**Status:** Documentation only. No credentials printed. Follow the steps below when ready to configure production.

---

## 1. Neon Production Database — Connection Strings

**Project:** `hackathonos-prod` (`long-pond-80462367`)
**Branch:** `production` (`br-still-shape-bilui4hr`)
**Region:** `aws-ap-southeast-1`
**PostgreSQL version:** 18
**Database name:** `neondb`
**User:** `neondb_owner`

### 1.1 Pooled Connection (Vercel Runtime — **set in Vercel Dashboard**)

```
postgresql://neondb_owner:<PASSWORD>@ep-autumn-frost-bi4c2xz5-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?channel_binding=require&sslmode=require&pgbouncer=true
```

- Hostname contains `-pooler`
- Includes `pgbouncer=true` query parameter
- **Use for:** Vercel `DATABASE_URL` environment variable (Production scope)

### 1.2 Direct Connection (Migrations Only — **never set in Vercel**)

```
postgresql://neondb_owner:<PASSWORD>@ep-autumn-frost-bi4c2xz5.c-5.ap-southeast-1.aws.neon.tech/neondb?channel_binding=require&sslmode=require
```

- Hostname does **not** contain `-pooler`
- Does **not** include `pgbouncer=true`
- **Use for:** One-time migration command only (`NODE_ENV=production DATABASE_URL="<DIRECT>" pnpm --filter @workspace/db run migrate`)
- **Never** use as long-lived runtime value

---

## 2. Vercel Project Configuration

**Project ID:** `prj_8Asyzu0T0Sso26WxjZeCAowT8rpM`
**Org ID:** `team_N29cGkTQqAvy0YTX9VksLRDw`
**Project Name:** `hackathonos`
**Framework:** Detected automatically (Vite + API server)
**Build Command:** `pnpm install --frozen-lockfile && pnpm run build`
**Output Directory:** `artifacts/hackathon-os/dist/public`
**Install Command:** `pnpm install --frozen-lockfile`

### 2.1 Required Environment Variables (Production Scope)

Set these in **Vercel Dashboard → Project → Settings → Environment Variables → Production**:

| Variable                     | Value                                    | Source                                                                  |
| ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`               | **Pooled connection string** (from §1.1) | Neon Console → Project → Connection Details → Pooled connection         |
| `CLERK_SECRET_KEY`           | `sk_live_...`                            | Clerk Dashboard → Production App → API Keys → Secret Key                |
| `CLERK_PUBLISHABLE_KEY`      | `pk_live_...`                            | Clerk Dashboard → Production App → API Keys → Publishable Key           |
| `VITE_CLERK_PUBLISHABLE_KEY` | `pk_live_...`                            | **Same as `CLERK_PUBLISHABLE_KEY`** — frontend reads this at build time |
| `BASE_PATH`                  | `/`                                      | Fixed — app served at root                                              |
| `PORT`                       | `19678`                                  | Fixed — local dev/preview only; ignored in Vercel serverless            |

### 2.2 Optional Environment Variables (Production Scope)

| Variable          | Value                                  | Notes                                             |
| ----------------- | -------------------------------------- | ------------------------------------------------- |
| `LOG_LEVEL`       | `info`                                 | Or `warn`/`error` for less noise                  |
| `OPENAI_API_KEY`  | `sk-...`                               | Optional — only for AI generative features        |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1`            | Optional — override for OpenAI-compatible gateway |
| `OPENAI_MODEL`    | `gpt-4o-mini`                          | Optional — defaults to `gpt-4o-mini`              |
| `SMTP_HOST`       | `smtp.example.com`                     | Optional — required for team invitation emails    |
| `SMTP_PORT`       | `587`                                  | Optional                                          |
| `SMTP_USER`       | `...`                                  | Optional                                          |
| `SMTP_PASS`       | `...`                                  | Optional                                          |
| `SMTP_SECURE`     | `false`                                | Optional                                          |
| `EMAIL_FROM`      | `HackathonOS <noreply@yourdomain.com>` | Optional                                          |
| `INVITE_BASE_URL` | `https://hackathonos.vercel.app`       | Optional — production URL for invitation links    |

### 2.3 Vercel-Specific Variables (Auto-set, do not override)

| Variable     | Value        |
| ------------ | ------------ |
| `VERCEL`     | `1`          |
| `VERCEL_ENV` | `production` |

---

## 3. Clerk Production App Configuration

### 3.1 Create Production App

1. Go to [Clerk Dashboard](https://dashboard.clerk.com)
2. Click **Create application** → name it **HackathonOS Production**
3. Select **Production** instance type
4. Configure authentication methods as needed (email, OAuth, etc.)

### 3.2 Set Production URLs

In **Clerk Dashboard → Application → Settings → Domains**:

| Setting               | Value                                                    |
| --------------------- | -------------------------------------------------------- |
| **Application URL**   | `https://hackathonos.vercel.app` (or your custom domain) |
| **Sign-in URL**       | `https://hackathonos.vercel.app/sign-in`                 |
| **Sign-up URL**       | `https://hackathonos.vercel.app/sign-up`                 |
| **After Sign-in URL** | `https://hackathonos.vercel.app/dashboard`               |
| **After Sign-up URL** | `https://hackathonos.vercel.app/dashboard`               |

### 3.3 Authorized Redirect URLs

In **Clerk Dashboard → Application → Settings → Redirect URLs**, add:

```
https://hackathonos.vercel.app/*
https://hackathonos.vercel.app/api/__clerk/*
https://hackathonos.vercel.app/__clerk/*
```

If using a custom domain, also add:

```
https://your-custom-domain.com/*
https://your-custom-domain.com/api/__clerk/*
https://your-custom-domain.com/__clerk/*
```

### 3.4 Get Production Keys

In **Clerk Dashboard → Application → API Keys**:

| Key                                 | Use For                                                       |
| ----------------------------------- | ------------------------------------------------------------- |
| **Secret Key** (`sk_live_...`)      | Vercel `CLERK_SECRET_KEY`                                     |
| **Publishable Key** (`pk_live_...`) | Vercel `CLERK_PUBLISHABLE_KEY` + `VITE_CLERK_PUBLISHABLE_KEY` |

---

## 4. Step-by-Step Configuration Order

### Step 1: Provision/Verify Neon Production Database

- Project `hackathonos-prod` already exists with branch `production` (`br-still-shape-bilui4hr`)
- Migrations 0000–0004 **already applied** (verified: `__drizzle_migrations` has 5 rows matching journal hashes)
- Tables exist but are empty (0 rows each) — this is expected

### Step 2: Run Migration Verification (One-time, Direct Connection)

Open a dedicated terminal:

```bash
# Export direct connection string from Neon Console (Direct connection tab)
export MIGRATION_DATABASE_URL='postgresql://neondb_owner:<PASSWORD>@ep-autumn-frost-bi4c2xz5.c-5.ap-southeast-1.aws.neon.tech/neondb?channel_binding=require&sslmode=require'

# Verify target (prints host/db/user only — no password)
DATABASE_URL="$MIGRATION_DATABASE_URL" node -e '
  const u = new URL(process.env.DATABASE_URL);
  console.log(JSON.stringify({
    host: u.hostname,
    database: u.pathname.slice(1),
    user: u.username,
    isPooler: u.hostname.includes("-pooler"),
    hasPgbouncerParam: u.search.includes("pgbouncer=true"),
    sslmode: u.searchParams.get("sslmode"),
  }, null, 2));
'
# MUST SHOW: isPooler=false, hasPgbouncerParam=false, sslmode=require

# Verify database name
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -Atc "select current_database();"
# MUST SHOW: neondb

# Migration status check (no-op — already applied)
NODE_ENV=production DATABASE_URL="$MIGRATION_DATABASE_URL" \
  pnpm --filter @workspace/db run migrate:status

# Verify migration hashes match
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -c \
  "SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;"

shasum -a 256 lib/db/drizzle/0000_*.sql lib/db/drizzle/0001_*.sql \
           lib/db/drizzle/0002_*.sql lib/db/drizzle/0003_*.sql \
           lib/db/drizzle/0004_*.sql
# DB hashes MUST match file hashes in same order

unset MIGRATION_DATABASE_URL
```

### Step 3: Configure Vercel Production Environment Variables

1. Go to [Vercel Dashboard](https://vercel.com/team_N29cGkTQqAvy0YTX9VksLRDw/hackathonos/settings/environment-variables)
2. For each variable in §2.1, click **Add New** → **Production** scope → enter value
3. **Critical:** `DATABASE_URL` must be the **pooled** string (§1.1), NOT the direct string
4. `VITE_CLERK_PUBLISHABLE_KEY` = same value as `CLERK_PUBLISHABLE_KEY`

### Step 4: Configure Clerk Production App

1. Create production app in Clerk Dashboard (§3.1)
2. Set domain URLs to `https://hackathonos.vercel.app` (§3.2)
3. Add redirect URLs (§3.3)
4. Copy production keys to Vercel (§3.4)

### Step 5: Authorize Deployment & Deploy

1. Ensure PR #10 is merged to `main` (already done on origin)
2. Authorize production deployment (explicit approval)
3. Push to `main` or trigger manual deploy in Vercel:

```bash
git push origin main
# OR
vercel --prod --token=<VERCEL_TOKEN>
```

### Step 6: Smoke Test

```bash
curl -s https://hackathonos.vercel.app/api/healthz   # {"status":"ok"}
curl -s https://hackathonos.vercel.app/api/readyz    # {"status":"ready"}
```

- `/readyz` returning `503`/DB errors → check Vercel `DATABASE_URL` (must be pooled string)

### Step 7: 22-Area Live QA

Run full QA against `https://hackathonos.vercel.app` with disposable accounts.

---

## 5. Critical Rules (Never Violate)

| Rule                                                                    | Enforcement                                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **Migrations use direct connection only**                               | `pgbouncer=true` must be absent; hostname must not contain `-pooler` |
| **Runtime uses pooled connection only**                                 | Vercel `DATABASE_URL` must have `-pooler` host + `pgbouncer=true`    |
| **Never reuse direct string as runtime value**                          | Direct string is for one-time migration command only                 |
| **Never commit `.env` or credentials**                                  | `.env`, `.env.*` are gitignored                                      |
| **Never run `drizzle-kit push` against production**                     | Use `migrate` only; `push` can drop tables                           |
| **Set `NODE_ENV=production` for migration commands**                    | Prevents fallback to localhost                                       |
| **Verify `DATABASE_URL_TEST` and `CI` are unset in migration terminal** | Guards against accidental test DB targeting                          |

---

## 6. Verification Checklist (Post-Deployment)

- [ ] Vercel build succeeds (check build logs)
- [ ] `/api/healthz` returns `{"status":"ok"}`
- [ ] `/api/readyz` returns `{"status":"ready"}`
- [ ] Clerk sign-in/sign-up works on production URL
- [ ] All 22 functional areas pass QA
- [ ] No console errors in browser devtools
- [ ] CSP headers present (check Network tab → Response Headers)

---

## 7. Rollback Procedure

If deployment fails:

1. **Vercel:** Promote previous deployment in Vercel Dashboard → Deployments
2. **Database:** Neon point-in-time restore to pre-migration branch (created in backup step)
3. **Clerk:** No rollback needed — keys are independent

---

**End of Configuration Document.** No credentials included. Retrieve passwords from Neon Console and Clerk Dashboard at configuration time.
