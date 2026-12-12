# HackathonOS — Production Database Setup (Neon)

> **Status: inspection only.** This document was produced without connecting
> to production, without running any migration, and without printing or
> requesting any credential. Follow the procedure in §8 exactly when you are
> ready to migrate. Do not improvise steps.
>
> **Scope:** PR #10 is merged. A separate production PostgreSQL project has
> been provisioned on Neon. This document covers applying migrations
> `0000`–`0004` to that fresh database, and nothing else.

---

## 1. Database package and migration tooling (inspected)

| Item                       | Value                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Package                    | `@workspace/db` at `lib/db/` (`lib/db/package.json`)                                                                               |
| ORM / migrator             | `drizzle-orm` `catalog:` (`0.45.2` in `pnpm-workspace.yaml`), driver `drizzle-orm/node-postgres` + `pg` `^8.23.0`                  |
| Migration generator        | `drizzle-kit` `^0.31.10` (`lib/db/package.json` devDependencies; installed `0.31.10`)                                              |
| Config                     | `lib/db/drizzle.config.ts` — schema `lib/db/src/schema/index.ts`, output folder `lib/db/drizzle/`, dialect `postgresql`            |
| Runtime pool               | `lib/db/src/index.ts` — `pg.Pool`, `max: 3`, `idleTimeoutMillis: 10_000`, `connectionTimeoutMillis: 5_000`, lazy Proxy `pool`/`db` |
| Migration bookkeeping      | table `drizzle.__drizzle_migrations` (`id SERIAL PK, hash text, created_at bigint`) — see §6                                       |
| Schema source of truth     | `lib/db/src/schema/{competitions,evidence,intel,teams,workflow-plans}.ts`, re-exported by `schema/index.ts`                        |
| Node / package manager     | Node `24.x` (`engines`), `pnpm@11.17.0` (`packageManager`)                                                                         |
| Disposable-DB test harness | `lib/db/scripts/test-migrations.sh` (`pnpm --filter @workspace/db run test:migrations`) — localhost only, see §7                   |
| Baseline helper            | `lib/db/scripts/mark-baseline-applied.mjs` + `schema-comparison.ts` — see §6/§8                                                    |

Local checkout note: this inspection ran on branch
`ci/hackathonos-ci-recovery` (`e493a90`), which is ahead of
`origin/main` (`bbbda47`). `git diff main...HEAD -- lib/db/` shows **no
difference in any migration file** — the only `lib/db` change is a runtime
pool Proxy bind fix in `src/index.ts`. The five migrations below are
byte-identical on `main`. **Run the production procedure from a clean
`main` checkout** (§8, step 1), not from the CI branch.

---

## 2. Exact database environment variables

The code reads exactly **three** database-related variables. There is no
`NEON_DATABASE_URL`, no `DIRECT_URL` variable, and no separate migration
variable in code — `drizzle.config.ts`, the runtime pool, and the baseline
script all read `process.env.DATABASE_URL` (tests read `DATABASE_URL_TEST`).

| Variable            | Where it is read                                                                                         | Required                                                         | Meaning                                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | `lib/db/drizzle.config.ts:4`, `lib/db/src/index.ts:31-33`, `lib/db/scripts/mark-baseline-applied.mjs:51` | **Yes, every environment** (hard error in production if missing) | PostgreSQL connection string `postgresql://user:pass@host/dbname?sslmode=require`. For **runtime** use the Neon **pooled** string; for **migrations** use the Neon **direct** string (§4).    |
| `DATABASE_URL_TEST` | `lib/db/src/index.ts:13,31-33` only                                                                      | Yes, **test mode only**                                          | Isolated test database. In `NODE_ENV=test` the runtime pool uses this and **never** `DATABASE_URL`. Set only in CI (`.github/workflows/ci.yml`). Must be **unset** when migrating production. |
| `NODE_ENV`          | `lib/db/drizzle.config.ts:7`, `lib/db/src/index.ts:11,36`                                                | Yes for production migration: set to `production`                | `production` → missing `DATABASE_URL` is a hard error, no localhost fallback. Anything else → falls back to `postgresql://localhost:5432/hackathon_os` with a warning (§7).                   |
| `CI`                | `lib/db/src/index.ts:12,17-22`                                                                           | `CI=true` in CI tests only                                       | Test guard: `NODE_ENV=test` refuses to start unless `CI=true` **and** `DATABASE_URL_TEST` is set. Must **not** be relied on for the migration step (§7).                                      |

Not database variables, but set alongside them in production (for context,
from `.env.example` / `docs/deployment.md`): `CLERK_SECRET_KEY`,
`CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY`, `BASE_PATH`,
`PORT` (local only), `LOG_LEVEL`, and the optional `OPENAI_*` / `SMTP_*`
variables. **None of them affect migrations.**

> Two `.env` files exist locally (`/.env`, `/lib/db/.env`, both gitignored).
> `drizzle.config.ts` reads `process.env` only — it does not load `.env`
> itself. **Do not rely on either file for production.** Set the variables
> explicitly on the command line / in the migration terminal (§8), and never
> `source` a local `.env` before a production migration.

---

## 3. Exact command to apply migrations 0000–0004

From the repository root, on a clean `main` checkout (§8):

```bash
# Baseline pre-step (idempotent; no-op on a fresh empty database — §6/§8):
pnpm --filter @workspace/db run migrate:baseline

# Apply every pending migration (0000 → 0004 on a fresh database):
pnpm --filter @workspace/db run migrate
```

Both are thin wrappers defined in `lib/db/package.json`:

```jsonc
"migrate":          "drizzle-kit migrate --config ./drizzle.config.ts",
"migrate:baseline": "node --experimental-strip-types ./scripts/mark-baseline-applied.mjs",
"migrate:status":   "drizzle-kit migrate --config ./drizzle.config.ts --verbose"
```

Equivalent long form, if you ever need it explicitly:

```bash
cd lib/db && pnpm exec drizzle-kit migrate --config ./drizzle.config.ts
```

Notes:

- There is **no per-migration command**. `drizzle-kit migrate` reads
  `lib/db/drizzle/meta/_journal.json`, compares recorded hashes against
  `drizzle.__drizzle_migrations`, and applies **all** pending entries in
  journal order. On the fresh Neon database that is `0000, 0001, 0002, 0003,
0004` in a single run. Re-running it afterwards is a no-op.
- `migrate:status` is **not** a read-only status check — it re-runs
  `migrate --verbose`. It is safe (already-applied migrations are skipped)
  and useful as a post-flight confirmation (§8), but do not treat the name
  as "dry run".
- **Never** use `pnpm --filter @workspace/db run push` or `push-force`
  (`drizzle-kit push`) against production. `push` diffs the live database
  against the TypeScript schema and can **drop** tables/columns;
  `migrate` only applies reviewed SQL. `lib/db/test/migration-scripts.test.mjs`
  enforces that no deployment path (`scripts/post-merge.sh`, docs, CI)
  runs `push`.

---

## 4. Direct vs pooled connection for migrations — **DIRECT required**

**Migrations must run over the Neon direct (unpooled) connection. The
runtime server must use the pooled connection. They are two different
strings for the same database.**

| Purpose                                                           | Neon string to use                                                             | Hostname contains                           | `?pgbouncer=true`       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------- | ----------------------- |
| `drizzle-kit migrate`, `migrate:baseline`, `pg_dump`/`pg_restore` | **Direct / unpooled** (Neon Console → connection string → "Direct connection") | _(no `-pooler`)_ e.g. `ep-….aws.neon.tech`  | **No — must be absent** |
| Runtime `DATABASE_URL` (Vercel/API serverless)                    | **Pooled** (Neon Console → "Pooled connection")                                | `-pooler`, e.g. `ep-…-pooler.aws.neon.tech` | Yes (`&pgbouncer=true`) |

Why: the migrator opens a single `pg` client, creates the `drizzle`
bookkeeping schema/table, and executes DDL (`CREATE TABLE/INDEX`,
`ALTER TABLE … ADD CONSTRAINT/COLUMN`) statement-by-statement inside
transactions. Neon pooling is transaction-mode PgBouncer: no session-level
features, no advisory locks across statements, and prepared-statement
restrictions. DDL through it fails or behaves unpredictably. The direct
endpoint is a normal PostgreSQL connection — exactly what
`drizzle-kit migrate` and `pg_dump` expect. (This matches how the repo
already runs migrations in CI: `.github/workflows/ci.yml` applies
migrations against a plain, unpooled `postgres:16-alpine` service
container.)

Practical consequences:

1. `drizzle.config.ts` only reads `DATABASE_URL`, so **override it for the
   migration commands only** (per-command env prefix, §8). Do **not**
   overwrite the pooled runtime value in Vercel or in your shell profile.
2. Both strings end with `?sslmode=require` on Neon. Keep it on the direct
   string too.
3. Before migrating, verify the hostname does **not** contain `-pooler`
   and the string does **not** contain `pgbouncer=true` (§8 has a
   credential-safe check that prints only host/db/user).
4. If you only have the pooled string handy, **stop**. Copy the direct
   string from the Neon Console first. Do not attempt `migrate` through
   the pooler "to see if it works".

---

## 5. The five migrations — verified contents and execution order

All five files live in `lib/db/drizzle/`. Every one is **additive only**
(`CREATE TABLE/INDEX`, `ADD CONSTRAINT`, `ADD COLUMN`) — no `DROP`, no
data `INSERT/UPDATE/DELETE` against application tables. Execution order is
journal order, `idx 0 → 4` (§6).

| #   | File                                              | Statements (verified by reading the SQL)                                                                                                                                                                                                                                                                                                                                               | Idempotent?                                                                                                                          |
| --- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 0   | `0000_baseline_existing_schema.sql` (3,422 B)     | `CREATE TABLE competitions, workflow_plans, workflow_tasks`; 3 FKs (all `ON DELETE cascade`); indexes `competitions_owner_deadline_idx`, `workflow_plans_competition_version_unique` (unique), `workflow_plans_competition_generated_idx`, `workflow_tasks_plan_order_idx`, `workflow_tasks_competition_idx`                                                                           | No — plain `CREATE TABLE`. On a fresh DB this is the desired first step; on a `push`-created DB it must be _recorded_, not run (§6). |
| 1   | `0001_add_workflow_evidence.sql` (1,345 B)        | `CREATE TABLE workflow_evidence` (16 columns); FK `competition_id → competitions` cascade, FK `task_id → workflow_tasks` **set null**; indexes `workflow_evidence_competition_task_idx`, `workflow_evidence_competition_idx`                                                                                                                                                           | No                                                                                                                                   |
| 2   | `0002_add_intel_engine_tables.sql` (8,651 B)      | 8 tables: `competition_analyses`, `analysis_requirements`, `research_findings`, `research_gaps`, `idea_candidates`, `idea_evaluations`, `idea_rubrics`, `build_briefs`; 9 FKs (cascade, plus `build_briefs.idea_id` set null); 12 indexes incl. uniques `competition_analyses_competition_version_unique`, `idea_evaluations_idea_dimension_unique`, `idea_rubrics_competition_unique` | No                                                                                                                                   |
| 3   | `0003_add_team_collaboration.sql` (3,781 B)       | `CREATE TABLE IF NOT EXISTS competition_members, competition_invites, share_links` (with role `CHECK` constraint); 4 FKs added via `DO $$ … EXCEPTION WHEN duplicate_object … $$` guards; 6 indexes `IF NOT EXISTS`; `ALTER … ADD COLUMN IF NOT EXISTS rejected_at` on `competition_invites`                                                                                           | **Yes** — hand-written to be re-runnable over a prior `push`                                                                         |
| 4   | `0004_add_research_gap_support_level.sql` (264 B) | `ALTER TABLE research_gaps ADD COLUMN IF NOT EXISTS support_level text DEFAULT 'MISSING' NOT NULL`                                                                                                                                                                                                                                                                                     | **Yes** — hand-written, re-runnable                                                                                                  |

Expected end state after `0004` — **15 application tables** in schema
`public`: `competitions`, `workflow_plans`, `workflow_tasks`,
`workflow_evidence`, `competition_analyses`, `analysis_requirements`,
`research_findings`, `research_gaps`, `idea_candidates`, `idea_evaluations`,
`idea_rubrics`, `build_briefs`, `competition_members`, `competition_invites`,
`share_links` — plus the bookkeeping table `drizzle.__drizzle_migrations`
(16 tables total). `0003`/`0004` being idempotent does **not** make the set
safe to re-run by hand with `psql -f`: `0000`–`0002` will fail with
"already exists". Always apply through `drizzle-kit migrate`, which tracks
what has run (§6).

---

## 6. Migration journal and tracking mechanism

**Journal:** `lib/db/drizzle/meta/_journal.json`
(`version: "7"`, `dialect: "postgresql"`). Entries, in order:

| idx | tag                                   | when (journal `when`, ms) |
| --- | ------------------------------------- | ------------------------- |
| 0   | `0000_baseline_existing_schema`       | `1792660271916`           |
| 1   | `0001_add_workflow_evidence`          | `1792660293231`           |
| 2   | `0002_add_intel_engine_tables`        | `1792664601259`           |
| 3   | `0003_add_team_collaboration`         | `1792664601260`           |
| 4   | `0004_add_research_gap_support_level` | `1792664601261`           |

Each entry: `version: "7"`, `breakpoints: true`. `when` is strictly
ascending and matches the `NNNN_…` filename prefix — execution order is
unambiguous.

**Tracking table:** `drizzle.__drizzle_migrations`
(`id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint`), configured
in `drizzle.config.ts` (`migrations.table/schema`) and created by the
migrator / baseline script with exactly that shape. For each applied
migration the migrator inserts one row: `hash = sha256(raw .sql file
contents)`, `created_at = journal.when`. On every run it reads the recorded
hashes and applies only entries whose hash is absent. That is what makes
`pnpm --filter @workspace/db run migrate` safe to re-run: after a successful
production run the table holds **5 rows**, and a second run applies nothing.

**Baseline mechanism** (`pnpm --filter @workspace/db run migrate:baseline`,
script `lib/db/scripts/mark-baseline-applied.mjs`): exists for databases
created with `drizzle-kit push`, which have the schema but no history. It
structurally compares the live schema against `0000` (every baseline table/
column/index/FK must already be present; extra objects are reported as
drift, not an error) and then records **only** the baseline hash row —
executing none of `0000`'s SQL, touching no application table. Behaviour:

- **Empty database** (no application tables) → prints
  "Nothing to record", exits `0`. _This is the expected Neon case._
  `migrate` then creates everything from `0000`.
- **Schema already contains the baseline** → records the one hash row
  (idempotent; a second run changes nothing). Use `--check` to verify
  without writing.
- **Drifted / partial schema** → refuses, exits `1`, writes nothing.
  **Stop and investigate; do not force with `push`.**

**Known anomaly — missing snapshots for `0003`/`0004`:**
`lib/db/drizzle/meta/` contains `0000_snapshot.json`,
`0001_snapshot.json`, `0002_snapshot.json` and `_journal.json`, but **no**
`0003_snapshot.json` / `0004_snapshot.json`. `0003` and `0004` were
hand-written and hand-entered in the journal (note the `+1ms` `when`
values). This does **not** block `migrate` — the migrator needs only the
journal + SQL files — but the next `drizzle-kit generate` (from
`src/schema`) will diff against the `0002` snapshot and may try to re-emit
the `0003`/`0004` changes. **Do not run `generate` as part of the production
procedure**, and treat snapshot backfill as a follow-up code task, not a
migration-day fix.

There are **no down/rollback migrations** and drizzle-kit `0.31` has no
`down` command in this setup. Rollback is §9 (restore), never ad-hoc SQL.

---

## 7. Can a dev/test database be targeted by mistake? — verified

**Runtime (API server / tests) — guarded in code**
(`lib/db/src/index.ts:createPool`):

- `NODE_ENV=test` **requires** `CI=true` **and** `DATABASE_URL_TEST`, and
  connects **only** to `DATABASE_URL_TEST`. Even if `DATABASE_URL` points
  at production, tests cannot reach it. Missing either guard → throws.
- `NODE_ENV=production` with no `DATABASE_URL` → throws. No fallback.
- Any other `NODE_ENV` (development/unset) with no `DATABASE_URL` → warns
  and falls back to `postgresql://localhost:5432/hackathon_os`.

**CI (`/.github/workflows/ci.yml`) — isolated by construction:** ephemeral
`postgres:16-alpine` service container, database `hackathon_os_test`,
`NODE_ENV=test`, `CI=true`, both `DATABASE_URL` and `DATABASE_URL_TEST`
pointing at `localhost:5432/hackathon_os_test`. The CI migration step
(`pnpm --filter @workspace/db run migrate`) can only ever hit that
container, which is destroyed with the job.

**Disposable migration test (`test-migrations.sh`) — localhost only:**
creates `hackathon_os_migtest_$$` via `psql -h localhost`, drops it on
`EXIT` trap, never reads `DATABASE_URL`.

**Migration tooling — NOT code-guarded; procedure must compensate:**

- `drizzle.config.ts` has **no test-mode guard**. If someone ran
  `drizzle-kit migrate` with `NODE_ENV=test` (or `CI` set) and
  `DATABASE_URL` pointing at production, it **would** migrate production.
  Likewise, running it in development mode with `DATABASE_URL` unset
  silently targets local `hackathon_os` instead of failing — the failure
  direction is "misses production", but it would leave you believing
  production was migrated.
- There is no hostname allowlist anywhere. Target verification is
  therefore the operator's preflight duty in §8: dedicated terminal,
  `NODE_ENV=production` explicitly set, `DATABASE_URL_TEST`/`CI` verified
  unset or inert, and host/dbname printed (credentials masked) and eyeballed
  against the Neon Console **before** `migrate` runs.

Conclusion: tests and CI cannot touch production. The only debatable surface
is an operator running the migration commands with the wrong environment —
§8 is written to make that impossible to do silently.

---

## 8. Safe production migration procedure (Neon, fresh database)

Run every block in order. **Stop on the first non-zero exit.** Replace the
two placeholders with values copied from the Neon Console
(Disconnect/Connection details for the production project) — never paste
real strings into git, logs, chat, or this file.

### 8.1 Preflight — clean `main`, dependencies, gates

```bash
git switch main
git pull --ff-only origin main
git status --porcelain            # must print nothing (clean tree)
git rev-parse --short HEAD        # record this commit; confirm PR #10 is in history:
git log --oneline -5 --grep='10'  # and/or verify in GitHub that PR #10 merged to main

cat lib/db/drizzle/meta/_journal.json   # confirm idx 0..4 tags exactly as in §6
ls lib/db/drizzle/                      # confirm 0000_…sql … 0004_…sql present

node --version                    # must be v24.x
pnpm --version                    # must be 11.17.0

pnpm install --frozen-lockfile
pnpm run typecheck
pnpm --filter @workspace/db run test   # migration-scripts + schema-comparison unit tests
```

If this checkout is the CI-recovery branch, do **not** migrate from it:
`git switch main` first (see §1 note — migrations are identical, but the
procedure is defined on `main`).

### 8.2 Dedicated migration terminal — set variables, prove the target

Open a **fresh terminal** used for nothing else. Export the direct string
under a scratch name, then expose it as `DATABASE_URL` **only** for the
migration commands via per-command prefix (never write it to `.env`, never
export it into a profile):

```bash
# Paste the DIRECT (unpooled) string from the Neon Console:
export MIGRATION_DATABASE_URL='postgresql://<user>:<pass>@<host>.aws.neon.tech/<dbname>?sslmode=require'

# Prove the target WITHOUT printing the password (host, db, user, pooler flag only):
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
# REQUIRED: isPooler=false, hasPgbouncerParam=false, sslmode=require,
# host/database/user exactly match the Neon Console production project.
# If isPooler=true → STOP. You pasted the pooled string. Get the direct one.

# Prove the server agrees (prints database name only, no credentials):
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -Atc "select current_database();"
```

Guards for this terminal (must hold before any migration command):

```bash
echo "NODE_ENV=${NODE_ENV:-<unset>} CI=${CI:-<unset>} DATABASE_URL_TEST=${DATABASE_URL_TEST:+SET}"
# DATABASE_URL_TEST must print empty/<unset>. CI must be unset.
# (NODE_ENV is set to production per-command below, not exported globally.)
```

### 8.3 Snapshot before you touch anything (§9)

On a fresh Neon project this is belt-and-braces, and it is also how you
establish the restore point. Do **both**:

1. **Neon Console:** note the current point-in-time / create a pre-migration
   branch (Branches → New branch from current state, or record the PITR
   timestamp). Name it e.g. `pre-migration-0000-0004-<date>`.
2. **Portable dump** of the (currently empty) database, §9.1. Verify it
   restores (§9.2) before proceeding. On an empty DB this is seconds.

### 8.4 Baseline check, then migrate

```bash
# 1) Baseline — expected on fresh Neon: "Nothing to record", exit 0.
NODE_ENV=production DATABASE_URL="$MIGRATION_DATABASE_URL" \
  pnpm --filter @workspace/db run migrate:baseline:check
#    --check writes nothing. If it exits 1 (drift) → STOP, §6. Do not proceed.

NODE_ENV=production DATABASE_URL="$MIGRATION_DATABASE_URL" \
  pnpm --filter @workspace/db run migrate:baseline
#    Fresh DB: still "Nothing to record", exit 0. Correct.

# 2) Apply 0000 → 0004 in journal order:
NODE_ENV=production DATABASE_URL="$MIGRATION_DATABASE_URL" \
  pnpm --filter @workspace/db run migrate
#    Expected: drizzle-kit reports all 5 migrations applied, exit 0.
#    Any error (e.g. "already exists", auth, SSL) → STOP. Do not retry with push.
#    Diagnose from the error; partially-applied state is recoverable because
#    applied migrations are hash-recorded (§6) — fix the cause, re-run migrate.

# 3) Idempotent confirmation — applies nothing, prints what it sees:
NODE_ENV=production DATABASE_URL="$MIGRATION_DATABASE_URL" \
  pnpm --filter @workspace/db run migrate:status
```

### 8.5 Verify the migrated schema

```bash
# Bookkeeping: exactly 5 rows, hashes = sha256 of the .sql files:
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -c \
  "SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;"

shasum -a 256 lib/db/drizzle/0000_*.sql lib/db/drizzle/0001_*.sql \
               lib/db/drizzle/0002_*.sql lib/db/drizzle/0003_*.sql \
               lib/db/drizzle/0004_*.sql
# Compare: the 5 DB hashes must match these 5 file hashes (same order).

# Application tables: exactly the 15 in §5 (bookkeeping table is in `drizzle`):
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -c "\dt public.*"

# Spot-check the two hand-written migrations actually landed:
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -Atc \
  "SELECT column_name FROM information_schema.columns WHERE table_name='research_gaps' AND column_name='support_level';"
#   → support_level
DATABASE_URL="$MIGRATION_DATABASE_URL" psql "$MIGRATION_DATABASE_URL" -Atc \
  "SELECT column_name FROM information_schema.columns WHERE table_name='competition_invites' AND column_name='rejected_at';"
#   → rejected_at
```

All checks pass → migrations are applied and tracked. **Do not** edit
`drizzle.__drizzle_migrations` by hand; if a hash ever mismatches, stop and
investigate (it means a `.sql` file changed after being applied).

### 8.6 Wire runtime to the pooled string, deploy, smoke-test

Migrations are done. Now — separately — give the **server** the pooled
string. Never reuse the direct string as the long-lived runtime value:

1. Vercel → Project → Settings → Environment Variables → set
   `DATABASE_URL` (Production, and Preview if desired) to the Neon
   **pooled** string (`-pooler` host, `?sslmode=require&pgbouncer=true`).
   This is a different value from `$MIGRATION_DATABASE_URL`; do not paste
   the direct string here.
2. Redeploy production from `main`.
3. Smoke-test:
   ```bash
   curl -s https://<your-production-domain>/api/healthz    # {"status":"ok"}
   curl -s https://<your-production-domain>/api/readyz     # {"status":"ready"}
   ```
   `/readyz` returning `503`/DB errors means the pooled variable/interpolated
   host is wrong — check Vercel env, not the migration state.
4. Clear the scratch variable in the migration terminal:
   ```bash
   unset MIGRATION_DATABASE_URL
   ```

**Forbidden at every step:** `pnpm --filter @workspace/db run push`,
`push-force`, `drizzle-kit push/drop`, hand-editing migration SQL or
`__drizzle_migrations`, running `generate` against production, pointing
tests at this database, committing any `.env` or dump file.

---

## 9. Backup and restoration verification

The repository ships **no** backup script (no `pg_dump`/`pg_restore`
anywhere in `lib/db/`, `scripts/`, or CI — `docs/deployment.md` defers to
Neon point-in-time recovery). Use Neon's native restore point **plus** a
portable `pg_dump` you verify yourself. Both use the **direct** connection
(§4). Keep dumps **outside the repo** (e.g. `~/backups/hackathonos/`,
encrypted storage) — never commit them.

### 9.1 Take a backup (before migrating; repeat after, §8.5)

```bash
mkdir -p ~/backups/hackathonos
STAMP="$(date +%Y%m%d-%H%M%S)"

# Portable custom-format dump (schema + data). Empty DB → tiny file, still take it:
pg_dump "$MIGRATION_DATABASE_URL" -Fc -f ~/backups/hackathonos/pre-migration-$STAMP.dump
echo "exit=$?"   # must be 0; check the file is non-empty:
ls -lh ~/backups/hackathonos/pre-migration-$STAMP.dump
pg_restore --list ~/backups/hackathonos/pre-migration-$STAMP.dump | head -n 20
# Must list table definitions without error. No output/errors = suspect dump: redo it.
```

Client version: `pg_dump --version` — use PostgreSQL 16+ client tools
(matching/exceeding the server major) to avoid version-mismatch warnings.

### 9.2 Verify restoration — into a throwaway database (never over production)

```bash
# Scratch database on the SAME Neon project (or a scratch Neon project).
# Use a throwaway name; drop it afterwards. Do NOT restore over production to "test".
psql "$MIGRATION_DATABASE_URL" -c 'CREATE DATABASE hackathon_os_restore_check;'

pg_restore --dbname="postgresql://<user>:<pass>@<host>.aws.neon.tech/hackathon_os_restore_check?sslmode=require" \
  --no-owner ~/backups/hackathonos/pre-migration-$STAMP.dump
echo "exit=$?"   # 0 (or only benign warnings); investigate any error before trusting it.

psql "postgresql://<user>:<pass>@<host>.aws.neon.tech/hackathon_os_restore_check?sslmode=require" -c "\dt public.*"
psql "postgresql://<user>:<pass>@<host>.aws.neon.tech/hackathon_os_restore_check?sslmode=require" -Atc \
  "SELECT count(*) FROM drizzle.__drizzle_migrations;"   # 0 pre-migration / 5 post-migration

# Clean up the scratch database:
psql "$MIGRATION_DATABASE_URL" -c 'DROP DATABASE hackathon_os_restore_check;'
```

A restore is "verified" only when `pg_restore` exits cleanly **and** the
scratch database shows the expected tables (and, for a post-migration dump,
`__drizzle_migrations` count = 5). An unverified dump is not a backup.

### 9.3 Restore in anger (rollback of a bad migration)

There is no `drizzle-kit down`. Rollback = restore (§8.3's restore point):

1. **Preferred — Neon:** Branches / Restore → restore the production branch
   to the pre-migration point-in-time (or promote the
   `pre-migration-…` branch created in §8.3). Repoint
   `DATABASE_URL` (pooled) in Vercel if the endpoint changed. Redeploy.
2. **Portable — `pg_restore`:** restore the §9.1 dump into a **new** Neon
   database/branch (per §9.2, verified), then repoint Vercel's pooled
   `DATABASE_URL` at it. Never `pg_restore` destructively over the live
   production database as a first resort.
3. After any restore, re-run §8.5 verification against the restored target
   (table list + `__drizzle_migrations` count/hashes must match the
   restore point), and re-run §8.6 smoke tests.

---

## Appendix — quick reference

| Need                      | Exact command                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| Apply 0000–0004           | `NODE_ENV=production DATABASE_URL="<DIRECT>" pnpm --filter @workspace/db run migrate`          |
| Baseline (pre-step)       | `NODE_ENV=production DATABASE_URL="<DIRECT>" pnpm --filter @workspace/db run migrate:baseline` |
| Baseline, read-only check | `… run migrate:baseline:check`                                                                 |
| Confirm applied (no-op)   | `… run migrate:status` (= `migrate --verbose` — applies nothing new)                           |
| What has run              | `SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;`                   |
| File hashes to compare    | `shasum -a 256 lib/db/drizzle/000*.sql`                                                        |
| Backup                    | `pg_dump "<DIRECT>" -Fc -f ~/backups/hackathonos/pre-migration-<stamp>.dump`                   |
| Verify backup             | `pg_restore --list <dump>` + restore into scratch DB (§9.2)                                    |
| Runtime (Vercel)          | `DATABASE_URL` = Neon **pooled** string — set in Vercel, never the direct string               |
| **Never in production**   | `push`, `push-force`, `drizzle-kit push`, hand SQL, `generate`                                 |

_End of inspection. No production connection was made and no migration was
executed in producing this document._
