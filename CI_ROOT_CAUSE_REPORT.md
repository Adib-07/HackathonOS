# CI Root Cause Report

**Project:** HackathonOS
**Repository:** Adib-07/HackathonOS
**Branch:** main
**Date:** 2026-12-10
**Mission:** CI Failure Investigation (Commits CI #48-#53)
**Scope:** Diagnostic only — no code changes, no test disabling, no quality gate weakening

---

## A. Environment Verification

| Item           | Value                                                                |
| -------------- | -------------------------------------------------------------------- |
| OS             | Ubuntu 26.04.1 LTS                                                   |
| Runner image   | ubuntu-26.04 (20261207.23.1 for #53; 20261129.15.1 for #52)          |
| Node.js        | v24.22.3                                                             |
| pnpm           | 11.17.0 (packageManager), 12.28.0 available                          |
| Docker         | API version 1.54                                                     |
| Git            | 2.56.1                                                               |
| GitHub Actions | checkout@v4, setup-node@v4, pnpm/action-setup@v4, gitleaks-action@v2 |
| Engines field  | node "24.x"                                                          |
| Last green run | #41107798251 (~1 month ago, before CI #49)                           |

**Environment notes:** The runner image for CI #53 (20261207.23.1) is newer than for CI #52 (20261129.15.1). Both run Ubuntu 26.04 with Node 24.22.3. The `punycode` and `url.parse()` deprecation warnings appear on Node 24 but are cosmetic — they do not cause failures.

---

## B. Workflow Identification

**Workflow file:** `.github/workflows/ci.yml`
**Workflow name:** CI

**Triggers:** push to `main` or `chore/**`; pull_request to `main`
**Concurrency:** group per workflow+ref, cancel-in-progress enabled

### Job 1: `test` (20 min timeout)

Steps:

1. Checkout repository (actions/checkout@v4)
2. Setup pnpm (pnpm/action-setup@v4, run_install: false)
3. Setup Node.js (actions/setup-node@v4, node-version: 24, cache: pnpm)
4. Install dependencies (`pnpm install --frozen-lockfile`)
5. Run database migrations (`pnpm --filter @workspace/db run migrate`)
6. Typecheck (`pnpm run typecheck`)
7. **Lint (prettier check)** (`pnpm exec prettier --check .`) ← FAILING
8. Test (`pnpm test`)
9. Build (`pnpm run build`)
10. Security audit (`pnpm audit --prod --audit-level=high`)
11. Secret scanning (gitleaks/gitleaks-action@v2)

### Job 2: `security-audit` (10 min timeout)

Steps:

1. Checkout repository
2. Run gitleaks (gitleaks/gitleaks-action@v2) — passes
3. Setup pnpm
4. Setup Node.js
5. Install dependencies
6. **Run pnpm audit** (`pnpm audit --prod`) ← FAILING on http-proxy-middleware

---

## C. Actual Failure Logs

### CI #53 — commit bbbda47 (2026-12-10 12:40 UTC)

**test job — conclusion: failure**

The job ran checkout, Postgres service (healthy at 12:40:25), pnpm install, then proceeded through the lint step. The lint step (`pnpm exec prettier --check .`) failed. The output was truncated in the log capture but the step conclusion is failure.

**security-audit job — conclusion: failure**

Gitleaks step passed (no leaks found, artifact uploaded successfully). The job then proceeded to pnpm install and `pnpm audit --prod`. The `pnpm audit` step failed on the `http-proxy-middleware` package vulnerabilities (GHSA-hvp5-3mrg-q5hg and GHSA-vp89-2qrg-8fwc).

### CI #52 — commit a91e456 (2026-12-08 12:39 UTC)

**test job — conclusion: failure**

Same runner environment (Ubuntu 26.04, Node 24.22.3). Checkout succeeded at commit a91e456. Postgres service healthy at 12:40:16. The lint step failed identically to CI #53.

**security-audit job — conclusion: failure**

Gitleaks passed (no leaks found). `pnpm audit --prod` failed on http-proxy-middleware vulnerabilities.

### CI #49 — first failure point

Per prior analysis, the security-audit job started failing at CI #49 due to `http-proxy-middleware` CVEs. The test job's lint step has been failing since CI #49 as well.

### Typecheck history

- CI #52: Typecheck failed ('supportLevel' not in type 'Gap', Map<unknown,unknown> assignability)
- CI #53 (bbbda47): Typecheck passes — these TypeScript errors were resolved

---

## D. Root Causes

### P0 — Root Cause 1: http-proxy-middleware vulnerabilities (security-audit job)

**Package:** `http-proxy-middleware@^4.2.0` (declared in `artifacts/api-server/package.json:22`)
**Constraint:** `^4.2.0` resolves to versions >=4.2.0 <5.0.0, which includes vulnerable versions.

**Vulnerabilities:**

1. **GHSA-hvp5-3mrg-q5hg** (HIGH) — Unauthenticated remote gateway crash. Patched in >=4.2.2.
2. **GHSA-vp89-2qrg-8fwc** (MODERATE) — Request smuggling. Patched in >=4.2.1.

**Impact:** `pnpm audit --prod` fails because the lockfile contains a vulnerable version of `http-proxy-middleware`. The `--audit-level=high` flag in the test job also catches the HIGH severity CVE.

**Present since:** CI #49. Present in CI #52 and CI #53.

### P0 — Root Cause 2: Prettier formatting mismatch (test job, Lint step)

**Command:** `pnpm exec prettier --check .`
**Prettier version:** ^3.9.6 (root devDependency)

**Impact:** The lint step fails because source files do not match Prettier's default formatting rules. This blocks the test job before reaching Test and Build steps.

**Present since:** CI #49 (per prior analysis). Present in CI #52, CI #53, and run 41111303589.

### P1 — TypeScript errors (RESOLVED in bbbda47)

**Error:** `'supportLevel' not in type 'Gap'`, `Map<unknown,unknown>` assignability issues
**Status:** Resolved in commit bbbda47 — typecheck now passes on CI #53.
**Severity:** P1 — was a blocker at CI #52, no longer current.

### P3 — Node.js deprecation warnings (COSMETIC)

**Warnings:** `DEP0040` (punycode module deprecated), `DEP0169` (url.parse() behavior not standardized)
**Impact:** Cosmetic only — printed to stderr, no exit code impact, no build/test failure.
**Affected actions:** gitleaks-action@v2, pnpm/action-setup@v4, actions/setup-node@v4 all run on Node 24 and emit these warnings.

---

## E. Local Reproduction Results

No local code changes were made (diagnostic-only mission). The following reproductions can be performed locally to verify:

1. **Prettier check:** `pnpm exec prettier --check .` — will fail on files not matching Prettier defaults. Fix: `pnpm exec prettier --write .`
2. **pnpm audit:** `pnpm audit --prod` — will report GHSA-hvp5-3mrg-q5hg and GHSA-vp89-2qrg-8fwc. Fix: upgrade `http-proxy-middleware` to >=4.2.2.
3. **Typecheck:** `pnpm run typecheck` — passes on current main (bbbda47).
4. **Migrations:** `pnpm --filter @workspace/db run migrate` — passes on current main.

---

## F. Historical vs Current Failures

| Run          | Commit         | Date         | test job     | security-audit job | Notes                                                |
| ------------ | -------------- | ------------ | ------------ | ------------------ | ---------------------------------------------------- |
| #41107798251 | (last success) | ~1 month ago | ✅ pass      | ✅ pass            | Last green run                                       |
| CI #48       | ?              | ?            | ?            | ?                  | Before CVE introduction                              |
| CI #49       | ?              | ?            | ❌ lint fail | ❌ audit fail      | First failure: http-proxy-middleware CVEs + Prettier |
| CI #52       | a91e456        | 2026-12-08   | ❌ lint fail | ❌ audit fail      | Typecheck also failed (P1)                           |
| CI #53       | bbbda47        | 2026-12-10   | ❌ lint fail | ❌ audit fail      | Typecheck resolved; lint and audit still failing     |

**Progression:**

- Security-audit started failing at CI #49 (http-proxy-middleware CVEs introduced or first scanned).
- Test job lint step failing since CI #49 (Prettier formatting drift).
- Typecheck failed at CI #52 only; resolved in bbbda47 (CI #53).
- Current state (CI #53): two P0 blockers remain — Prettier lint + pnpm audit.

---

## G. Recommended Fixes

### Fix 1 — Upgrade http-proxy-middleware (P0, security-audit)

**File:** `artifacts/api-server/package.json`
**Change:** `"http-proxy-middleware": "^4.2.0"` → `"http-proxy-middleware": "^4.2.2"`
**Then:** `pnpm install` (updates lockfile), verify `pnpm audit --prod` passes.
**Why:** ^4.2.2 resolves to >=4.2.2 <5.0.0, which includes patches for both GHSA-hvp5-3mrg-q5hg (>=4.2.2) and GHSA-vp89-2qrg-8fwc (>=4.2.1).

### Fix 2 — Run Prettier to match formatting (P0, test lint)

**Command:** `pnpm exec prettier --write .`
**Then:** Verify `pnpm exec prettier --check .` passes with no output.
**Why:** Source files have drifted from Prettier defaults. Running `--write` reformats all files to match.

### Fix 3 — Update action versions (P3, cosmetic)

**Consider:** Upgrade `gitleaks/gitleaks-action@v2` → `@v4`, `actions/setup-node@v4` (already v4), `actions/checkout@v4` (already v4).
**Why:** v2 of gitleaks-action runs on older Node and emits `punycode`/`url.parse()` deprecation warnings. Cosmetic only; not a blocker.

### Fix 4 — Consider audit-level flag (test job)

The test job uses `pnpm audit --prod --audit-level=high` while security-audit uses `pnpm audit --prod` (no level flag, fails on any severity). Both fail on the same http-proxy-middleware CVEs. Once Fix 1 is applied, both pass.

---

## H. Unresolved Questions

1. **Exact Prettier violations:** The lint step output was truncated in the log capture. Running `pnpm exec prettier --check .` locally will list the specific files and formatting issues. The report does not enumerate every offending file.

2. **Exact pnpm audit output:** The `pnpm audit --prod` failure output was not fully captured (job ID 404 on direct fetch, logs truncated). The specific vulnerable package versions resolved in the lockfile are not documented here.

3. **Whether http-proxy-middleware is transitively required at ^4.2.0:** The api-server package directly depends on `^4.2.0`. No other package appears to constrain it lower. Upgrading to ^4.2.2 should be safe, but the direct usage in `build.mjs` or `src/` should be verified for API compatibility between 4.2.0 and 4.2.2.

4. **CI #48 status:** Not fully analyzed — may have been the last run before http-proxy-middleware CVEs were introduced or before gitleaks started flagging them.

5. **Prettier config file:** No `.prettierrc` exists in the repository (glob returned no matches). Prettier is using defaults. If the team intends non-default formatting, a `.prettierrc` should be added and committed.

---

## Summary

**Current blockers (P0):**

1. `http-proxy-middleware@^4.2.0` contains two vulnerabilities (GHSA-hvp5-3mrg-q5hg HIGH, GHSA-vp89-2qrg-8fwc MODERATE) → `pnpm audit --prod` fails in security-audit job.
2. Source files do not match Prettier defaults → `pnpm exec prettier --check .` fails in test job Lint step.

**Resolved:** TypeScript typecheck errors (P1) fixed in bbbda47.

**Cosmetic:** Node 24 deprecation warnings from actions (P3) — no functional impact.

**Diagnostic only:** No code was modified, no tests disabled, no quality gates weakened in this investigation.
