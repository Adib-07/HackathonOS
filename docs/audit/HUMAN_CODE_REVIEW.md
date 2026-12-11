# HackathonOS — Human Code Review (Stage 5)

**Date:** 2026-12-10
**Branch:** `main` (base commit `a91e456`)
**Review type:** Inspection-only. No code was edited, staged, committed, pushed, merged, or deployed for this review. No production database was touched.
**Source documents read in full:** `FINAL_AUDIT_REPORT.md`, `FINAL_RELEASE_READINESS.md`

> **Counting note (documented, not guessed):** The Stage 5 brief says 37 files (30 modified + 7 untracked). At inspection time the tree contained **38** changed files (30 modified + 8 untracked), because `FINAL_RELEASE_READINESS.md` itself is an additional untracked file beyond the 7 counted in that document. This report inventories all 38. `HUMAN_CODE_REVIEW.md` is the deliverable of this review and is not counted in its own inventory.

---

## A. Executive summary

The working tree resolves all five previously blocking issues (BLOCK-1 to BLOCK-5) and the fixes are verifiable in the code, not only in the audit narrative:

- `supportLevel` now flows end to end: computed in `gaps.ts`, persisted via the `research_gaps.support_level` column, mapped in the intel INSERT, present in the OpenAPI `ResearchGap` schema, and regenerated into the Zod and React clients.
- Migration 0003 is registered in the Drizzle journal and migration 0004 (the `support_level` column) was added and registered.
- `DELETE /competitions/:competitionId` is implemented owner-only with cascade semantics and wired to the Settings danger zone.
- `POST /competitions/:competitionId/tasks` (ad-hoc task creation) is implemented with params/body validation, owner check, latest-plan lookup, verification evaluation, and a 201 response.
- `EvidencePanel.tsx` renders machine-sourced evidence with a dedicated modifier class.

Prior verification evidence (from `FINAL_AUDIT_REPORT.md`, not re-run in this inspection-only stage) records 272 backend tests passing / 0 failing / 1 cancelled, 62 frontend tests passing, and 7 ClerkLoader tests passing (341 assertions total), with typecheck, build, and Prettier green. The single cancelled file is a documented test-runner teardown quirk (OBS-4), not an assertion failure.

No secrets were found in the inspected diffs, no production identity mechanism was weakened, and no unexpected or suspicious files were identified. The remaining items are decisions and minor hygiene (lockfile formatting churn, missing Drizzle snapshots for 0003/0004, a journal-version inconsistency in the audit narrative), not functional blockers. For that reason the verdict in section H is **APPROVE WITH CONDITIONS**, not unconditional approval.

---

## B. Complete file inventory (38 files inspected)

Necessity key: **Essential** = required for the release to build/run correctly. **Essential-together** = one member of a set that must be committed together or the tree will not typecheck/migrate. **Optional** = documentation/process artifact; inclusion is a human choice. **Formatting** = no behavioural change; commit or revert is safe but should be a conscious choice.

### B.1 Application code (backend)

| #   | File                                                       | What changed and why                                                                                                                                                                                                                                                                                                                                | Feature / block            | Necessity  |
| --- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------- |
| 1   | `artifacts/api-server/src/routes/competitions.ts` (+142)   | Adds `DELETE /competitions/:competitionId` (owner-only via `findOwnedCompetition`, schema-validated response) and `POST /competitions/:competitionId/tasks` (safeParse params/body, owner check, latest-plan lookup, `adhoc-` taskKey, verification evaluation, 201). This is the core missing-route work.                                          | BLOCK-3, BLOCK-4           | Essential  |
| 2   | `artifacts/api-server/src/lib/intel/gaps.ts` (+91)         | Adds `supportLevel` to the `Gap` interface; computes it in `buildDeterministicGaps` from overall requirement support and in `mergeAiGaps` from the sanitised claim kind (`SOURCE_SUPPORTED`→`ESTABLISHED`, `INFERENCE`→`PARTIALLY_SUPPORTED`, otherwise `MISSING`). Rest is Prettier reflow. Model gaps still cannot be promoted to verified facts. | BLOCK-1                    | Essential  |
| 3   | `artifacts/api-server/src/routes/intel.ts` (+1)            | Adds `supportLevel: gap.supportLevel` to the gap response/INSERT mapping. Without this line the field would be computed but never persisted or returned.                                                                                                                                                                                            | BLOCK-1                    | Essential  |
| 4   | `artifacts/api-server/src/routes/evidence.ts` (+24)        | Replaces reuse of `CreateEvidenceParams` with a dedicated `CollectMachineEvidenceParams` (UUID-validated `competitionId`) for the machine-collect route, plus formatting. Prevents a wrong-schema validation path on a security-sensitive endpoint.                                                                                                 | Machine-evidence hardening | Essential  |
| 5   | `artifacts/api-server/src/lib/evidence-collector.ts` (+30) | Formatting only (Prettier reflow of the `execFile` call and error cast). No logic change: allow-list, no-shell execution, timeout, and truncation are untouched.                                                                                                                                                                                    | Formatting                 | Formatting |
| 6   | `artifacts/api-server/src/app.ts` (+9/-1)                  | Formatting only (error-handler log object reflow). Stack traces remain suppressed in production (`isProd ? undefined : err.stack`).                                                                                                                                                                                                                 | Formatting                 | Formatting |
| 7   | `artifacts/api-server/src/routes/teams.ts` (+20/-10)       | Formatting only (import consolidation, log call reflow, invite-expiry condition reflow). No RBAC or token-handling logic change; the "do not log raw token" comment and behaviour are preserved.                                                                                                                                                    | Formatting                 | Formatting |

### B.2 Database schema and migration

| #   | File                                                                 | What changed and why                                                                                                                                                                                            | Feature / block  | Necessity                                                  |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------- |
| 8   | `lib/db/src/schema/intel.ts` (+2)                                    | Adds `supportLevel: text("support_level").notNull().default("MISSING")` to `researchGapsTable`. Gives existing rows a safe default so the NOT NULL column is backwards compatible.                              | BLOCK-1          | Essential                                                  |
| 9   | `lib/db/drizzle/0004_add_research_gap_support_level.sql` (untracked) | Idempotent `ALTER TABLE research_gaps ADD COLUMN IF NOT EXISTS support_level text DEFAULT 'MISSING' NOT NULL`. Safe to re-run if the column was added out-of-band. Purely additive; no data migration risk.     | BLOCK-1, BLOCK-2 | Essential                                                  |
| 10  | `lib/db/drizzle/meta/_journal.json` (+14)                            | Registers idx 3 (`0003_add_team_collaboration`) and idx 4 (`0004_add_research_gap_support_level`) at journal version 7. Before this, migration 0003 existed on disk but was invisible to `drizzle-kit migrate`. | BLOCK-2          | Essential-together (with #9 and the pre-existing 0003 SQL) |

### B.3 API contract (OpenAPI source of truth)

| #   | File                                  | What changed and why                                                                                                                                                                                                                                                                                                      | Feature / block           | Necessity                   |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------- |
| 11  | `lib/api-spec/openapi.yaml` (+103/-1) | Adds `DELETE /competitions/{id}` and `POST /competitions/{id}/tasks` operations; adds `CompetitionDeletion` and `TaskInput` schemas; adds `supportLevel` (required) to `ResearchGap`; widens evidence `source` enum from `[manual]` to `[manual, machine]`. This is the contract from which all generated clients derive. | BLOCK-1, BLOCK-3, BLOCK-4 | Essential (source of truth) |

### B.4 Generated clients (do not hand-edit; must match #11)

| #   | File                                                                     | What changed and why                                                                                                                                 | Feature / block      | Necessity          |
| --- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------ |
| 12  | `lib/api-zod/src/generated/api.ts` (+116/-2)                             | Regenerated Zod param/body/response schemas including `DeleteCompetition*` and `CreateTask*`. Server routes import these for `safeParse` validation. | BLOCK-3, BLOCK-4     | Essential-together |
| 13  | `lib/api-zod/src/generated/types/evidenceSource.ts` (+1)                 | Regenerated enum now includes `machine`.                                                                                                             | BLOCK-5 support      | Essential-together |
| 14  | `lib/api-zod/src/generated/types/researchGap.ts` (+2)                    | Regenerated interface gains required `supportLevel`.                                                                                                 | BLOCK-1              | Essential-together |
| 15  | `lib/api-zod/src/generated/types/index.ts` (+5)                          | Barrel exports for the five new type modules below.                                                                                                  | Codegen completeness | Essential-together |
| 16  | `lib/api-zod/src/generated/types/competitionDeletion.ts` (untracked)     | New generated `{id, deleted}` type for the DELETE response.                                                                                          | BLOCK-3              | Essential-together |
| 17  | `lib/api-zod/src/generated/types/researchGapSupportLevel.ts` (untracked) | New generated `ESTABLISHED / PARTIALLY_SUPPORTED / MISSING` const type.                                                                              | BLOCK-1              | Essential-together |
| 18  | `lib/api-zod/src/generated/types/taskInput.ts` (untracked)               | New generated ad-hoc task input type (title 1–300 chars, description max 5000, phase/priority enums, `estimatedMinutes` minimum 1).                  | BLOCK-4              | Essential-together |
| 19  | `lib/api-zod/src/generated/types/taskInputPhase.ts` (untracked)          | New generated 14-value phase enum.                                                                                                                   | BLOCK-4              | Essential-together |
| 20  | `lib/api-zod/src/generated/types/taskInputPriority.ts` (untracked)       | New generated 4-value priority enum.                                                                                                                 | BLOCK-4              | Essential-together |
| 21  | `lib/api-client-react/src/generated/api.ts` (+219)                       | Regenerated React Query hooks including `useDeleteCompetition` and `useCreateTask`. The Settings page depends on `useDeleteCompetition` existing.    | BLOCK-3, BLOCK-4     | Essential-together |
| 22  | `lib/api-client-react/src/generated/api.schemas.ts` (+61)                | Regenerated schema types mirroring #11 (evidence source, `CompetitionDeletion`, `ResearchGapSupportLevel`, `TaskInput*`).                            | BLOCK-1, BLOCK-4     | Essential-together |

Committing #1–#4 without #11–#22 (or vice versa) would break typecheck. They are one logical change.

### B.5 Frontend application

| #   | File                                                              | What changed and why                                                                                                                                                                                                                                                                                        | Feature / block | Necessity                     |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------- |
| 23  | `artifacts/hackathon-os/src/pages/settings.tsx` (+27/-7)          | Replaces the placeholder `console.log`/`alert` delete handler with the real `useDeleteCompetition` mutation, invalidates the competitions list and overview queries on success, and binds the confirm button's disabled/label state to `deleteCompetition.isPending`. The danger zone now actually deletes. | BLOCK-3         | Essential                     |
| 24  | `artifacts/hackathon-os/src/components/EvidencePanel.tsx` (+1/-1) | Machine-sourced evidence now renders a labelled "Machine collected" span instead of falling through to the raw value, with the `--machine` modifier class. Manual evidence rendering is unchanged.                                                                                                          | BLOCK-5         | Essential                     |
| 25  | `artifacts/hackathon-os/src/index.css` (+4)                       | Adds `.evidence-item-source--machine { font-weight: 600; }` so machine evidence is visually distinguished. Purely additive CSS.                                                                                                                                                                             | BLOCK-5         | Essential-together (with #24) |

### B.6 Tests

| #   | File                                                              | What changed and why                                                                                                                                                                              | Feature / block  | Necessity           |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------- |
| 26  | `artifacts/api-server/test/intel.test.mjs` (+57/-8)               | Updated/extended for `supportLevel` computation (imports `supportLevelFor`, deterministic and merge-path expectations). Guards BLOCK-1 against regression.                                        | BLOCK-1          | Essential           |
| 27  | `artifacts/api-server/test/machine-evidence.test.mjs` (+43/-16)   | Updated fixtures/assertions for machine-evidence collection via the dedicated params schema; parses server-generated UUIDs rather than assuming client IDs. Note OBS-4 teardown hang (section E). | Machine evidence | Essential           |
| 28  | `artifacts/api-server/test/evidence-collector.test.mjs` (+57/-23) | Updated collector tests (server-generated IDs, plan/task setup). Covers allow-list/fingerprint behaviour.                                                                                         | Machine evidence | Essential           |
| 29  | `artifacts/api-server/test/teams-backend.test.mjs` (+91/-35)      | Updated team/RBAC backend tests for current route behaviour (real HTTP server, auth header isolation). Guards the unchanged-but-reflowed `teams.ts`.                                              | Regression guard | Essential           |
| 30  | `artifacts/api-server/test/test-utils.mjs` (+5)                   | Adds guarded `server.closeAllConnections?.()` before `close` in `closeTestServer`. Attempted teardown improvement; did not cure OBS-4, but harmless and defensive.                                | OBS-4 mitigation | Optional (harmless) |
| 31  | `artifacts/hackathon-os/test/ClerkLoader.test.tsx` (+59/-13)      | Formatting only (Prettier reflow of assertions and proxy-logic expressions). No assertion semantics changed.                                                                                      | Formatting       | Formatting          |
| 32  | `scripts/smoke/clerk-fallback-regression.test.ts` (+41/-10)       | Formatting only (Playwright call reflow). No test-flow semantics changed.                                                                                                                         | Formatting       | Formatting          |

### B.7 Docs, lockfile, and audit artifacts

| #   | File                                     | What changed and why                                                                                                                                                                                                                                                                 | Feature / block | Necessity                 |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ------------------------- |
| 33  | `PROJECT_STATUS.md` (+20/-20)            | Table-column reflow only (Prettier). Content unchanged.                                                                                                                                                                                                                              | Docs hygiene    | Formatting                |
| 34  | `docs/environments.md` (+21/-21)         | Table reflow and a missing blank line before a numbered list; added trailing newline. Content unchanged. One pre-existing inaccuracy is untouched: it says `VITE_CLERK_PUBLISHABLE_KEY` is required while the audit report lists it under required vars too — consistent, no action. | Docs hygiene    | Formatting                |
| 35  | `FIX_LOG.md` (+1/-1)                     | Trailing-newline fix only.                                                                                                                                                                                                                                                           | Docs hygiene    | Formatting                |
| 36  | `pnpm-lock.yaml` (6,893 lines changed)   | Quote-style normalisation (single to double quotes) only. Prior audit (TASK F) verified **0 dependency version changes**, 353 quote-only package-key lines, 90 catalog-ref-only specifier lines. No semantic dependency change.                                                      | OBS-1           | Decision required (see H) |
| 37  | `FINAL_AUDIT_REPORT.md` (untracked)      | Stage audit acceptance report (A–R) recording BLOCK resolutions and test evidence. Process artifact; not needed to build or run.                                                                                                                                                     | Audit trail     | Optional                  |
| 38  | `FINAL_RELEASE_READINESS.md` (untracked) | Release-readiness summary (verdict: READY FOR HUMAN RELEASE APPROVAL). Process artifact; not needed to build or run.                                                                                                                                                                 | Audit trail     | Optional                  |

This file (`HUMAN_CODE_REVIEW.md`) becomes a 39th untracked file once created.

**Category totals:** application code 7 (#1–7), DB/schema/migration 3 (#8–10), API contract 1 (#11), generated 11 (#12–22), frontend 3 (#23–25), tests 7 (#26–32), docs 3 (#33–35), lockfile 1 (#36), audit artifacts 2 (#37–38). Total 38.

---

## C. Feature-by-feature explanation

**C.1 Competition deletion (BLOCK-3).** `DELETE /competitions/:competitionId` validates the ID with the generated Zod params schema, loads the competition through `findOwnedCompetition` (owner-scoped, so non-owners and missing IDs both receive 404 without leaking existence), deletes the row, and returns a schema-parsed `{id, deleted: true}`. Child rows are removed by the existing cascade FK design (plans, tasks, evidence, members, invites, share links, intel records). The Settings danger zone now calls the real generated hook and refreshes the list/overview queries instead of showing an alert.

**C.2 Ad-hoc task creation (BLOCK-4).** `POST /competitions/:competitionId/tasks` validates params and body (title required, 1–300 chars; description max 5000; `estimatedMinutes` minimum 1), checks ownership, requires an existing latest plan (404 otherwise), derives the new task's start from the last task's planned end, assigns an `adhoc-` prefixed unique task key, applies safe defaults (phase `implementation`, priority `medium`, 60 minutes), inserts, then recomputes verification from evidence via `evaluateTaskVerification` before serialising — so a new task can never claim a stale VERIFIED state. Returns 201.

**C.3 Gap support levels (BLOCK-1).** Deterministic gaps derive `supportLevel` from requirement-support classification; AI-merged gaps derive it from the sanitised claim kind, and the existing anti-fabrication rules still apply (no supporting finding → `HYPOTHESIS` → `MISSING`; model cannot promote to `VERIFIED_FACT`). The value is persisted (`support_level` default `MISSING` for legacy rows), included in the INSERT mapping, required in OpenAPI, and present in both generated client libraries.

**C.4 Machine evidence display (BLOCK-5).** The backend already stored `source: "machine"`; the contract enum now admits it, and the panel renders it with a distinct label and bold modifier style. Manual evidence paths are untouched.

**C.5 Migration registration (BLOCK-2).** Journal entries idx 3 and idx 4 make the team-collaboration and support-level migrations visible to `drizzle-kit migrate` in order. Migration 0004 is additive and idempotent.

**C.6 Formatting-only files (#5, #6, #7, #31–35).** Prettier (default config; no `.prettierrc` in repo) reflows. Each was inspected: no logic, assertion, or content semantics changed. They inflate the diff but carry near-zero behavioural risk. They should still be reviewed as churn because they make the substantive changes harder to scan — which is why this report separates them.

---

## D. Security assessment

Evidence basis: direct inspection of the diffs below plus the prior audit's test evidence. This stage did not re-run exploit tests; items marked "verified by inspection + prior tests" rest on both.

| Area                                                  | Finding                                                                                                                                                                                                                                                                                                                                                           | Evidence                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Authentication                                        | Production identity remains Clerk-only (`getAuth(req).userId`). The `x-test-user-id` bypass is accepted only when `NODE_ENV !== "production"`. No local passwords, no JWT issuance, no fallback auth introduced.                                                                                                                                                  | `artifacts/api-server/src/lib/auth.ts` (unchanged in this diff); audit section E |
| Authorization / ownership                             | Both new routes resolve the competition through `findOwnedCompetition` before any read/write and return 404 (not 403) for non-owned or missing competitions, avoiding existence leaks. Team routes (`team.ts` reflow only) retain owner/active-member checks.                                                                                                     | `competitions.ts` DELETE and POST handlers; audit section B (23/23 teams tests)  |
| Input validation                                      | New routes use generated Zod `safeParse` on both params and body before use; invalid input yields 400. `TaskInput` bounds title/description/estimatedMinutes in the contract and the generated schema. The machine-collect route now uses its own UUID params schema instead of reusing the create-evidence schema.                                               | `competitions.ts`, `evidence.ts`, `openapi.yaml` TaskInput                       |
| SQL safety                                            | All new queries go through Drizzle query builder with equality predicates on validated values; no string-concatenated SQL in the new code. Migration 0004 is a static DDL statement with no user input.                                                                                                                                                           | `competitions.ts` insert/delete; `0004_...sql`                                   |
| Command execution (machine evidence)                  | `execFile` with no shell; allow-list `["npm test","pnpm test","yarn test"]`; max 5 args, max 200 chars/arg; 60 s timeout via AbortController; output truncated at 4,000 bytes; SHA-256 fingerprint of the full command line; stored source `"machine"`. The collector diff is formatting-only, so these controls are unchanged from the previously audited state. | `evidence-collector.ts`, `evidence.ts`; audit section C                          |
| API exposure                                          | New endpoints are authenticated (401 via middleware responses in contract), owner-scoped, and return schema-parsed bodies (`additionalProperties: false` on new schemas), limiting accidental field leakage. Error handler still suppresses stack traces in production.                                                                                           | `openapi.yaml`, `app.ts`                                                         |
| Secrets                                               | Diff scan for secret/password/key/token assignments found no credential material (only pre-existing variable names such as `missingConfig` remained, none added). No `.env` files in the change set. Teams invite flow still logs only a safe summary, never the raw token.                                                                                       | Diff scan (this review); `teams.ts` comment preserved                            |
| Known limitations (pre-existing, not introduced here) | `rateLimit.ts` uses an in-memory store that does not share state across instances (OBS-5) — relevant only if horizontally scaling. Machine-evidence `cwd` is `process.cwd()` of the server; acceptable given the allow-list, but worth noting for future sandboxing.                                                                                              | Audit OBS-5; `evidence.ts`                                                       |

**Security conclusion:** No new vulnerabilities were introduced by this change set. The two new routes follow the existing ownership and validation patterns, and the security-sensitive collector is behaviourally unchanged. Residual risks are the pre-existing OBS-5 limitation and the general caution that any future widening of the command allow-list must re-open this review.

---

## E. Regression assessment

Evidence basis: `FINAL_AUDIT_REPORT.md` test evidence (TASK A–F), cross-checked against the nature of each diff in this review. Tests were **not** re-run in Stage 5 (inspection-only mandate), so these results are reported as prior verified evidence, not fresh execution.

| Suite                  | Prior result                    | Reviewer assessment                                                                                                                                                      |
| ---------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend (15 files)     | 272 pass / 0 fail / 1 cancelled | Consistent with diffs: new routes and `supportLevel` are covered by updated intel/machine-evidence/teams tests; formatting-only files cannot plausibly regress behaviour |
| Frontend               | 62 pass / 0 fail                | `EvidencePanel`/`settings.tsx` changes are additive; ClerkLoader test diff is formatting-only                                                                            |
| ClerkLoader vitest     | 7 pass / 0 fail                 | Assertions unchanged semantically                                                                                                                                        |
| Typecheck (4 projects) | PASS                            | Plausible only if generated files (#12–22) are committed together with the hand-written code — see condition in H                                                        |
| Build + Prettier       | PASS                            | Formatting files align with this                                                                                                                                         |

**OBS-4 (machine-evidence teardown hang):** `machine-evidence.test.mjs` reported 4 pass / 0 fail / 1 cancelled with a file-level event-loop hang on teardown under `--experimental-strip-types`, persisting after the `closeAllConnections()` mitigation (#30). All assertions pass; no active handles were found open. Classification: test-infrastructure quirk, not a product regression. Risk: CI job time (20-minute budget) and possible future timeout tightening. Monitor; do not block release.

**Regression conclusion:** No behavioural regressions are indicated by the inspected diffs or the recorded evidence. The principal regression risk would be process-level — committing hand-written code without its generated counterparts, or applying migrations 0003/0004 to a database that was previously `push`-ed into drift — both addressed by the conditions in section H.

---

## F. Database and migration assessment

| Idx | Tag                                   | Status in this change set                                     |
| --- | ------------------------------------- | ------------------------------------------------------------- |
| 0   | `0000_baseline_existing_schema`       | Pre-existing, registered                                      |
| 1   | `0001_add_workflow_evidence`          | Pre-existing, registered                                      |
| 2   | `0002_add_intel_engine_tables`        | Pre-existing, registered                                      |
| 3   | `0003_add_team_collaboration`         | **Registered by this change set** (`_journal.json` +14 lines) |
| 4   | `0004_add_research_gap_support_level` | **Added and registered by this change set**                   |

- **0004 safety:** purely additive (`ADD COLUMN IF NOT EXISTS ... DEFAULT 'MISSING' NOT NULL`); idempotent; no backfill logic needed because the server-side default computes `ESTABLISHED/PARTIALLY_SUPPORTED` for newly generated gaps, while legacy rows read as `MISSING` (the honest value for gaps generated before support levels existed).
- **Cascade design:** competition-scoped tables cascade on competition delete, with deliberate exceptions (`evidence.taskId`, `build_briefs.ideaId`, `share_links.memberId` → SET NULL). The new DELETE route relies on this; no manual child cleanup is needed or present.
- **Application evidence:** prior audit records 0003 and 0004 applied and smoke-tested against the disposable `hackathon_os_test` database only. No production database was modified. This review did not re-run migrations (inspection-only).
- **OBS-6 (non-blocking):** `meta/` snapshots exist only for 0000/0001/0002; 0003/0004 snapshots are missing. Because the SQL is hand-written and idempotent and has been applied successfully, this does not block committing, but snapshots should be generated before the next `drizzle-kit generate` run to avoid drift confusion.
- **Documentation inconsistency (minor, flag before commit):** `FINAL_AUDIT_REPORT.md` states journal entry idx 4 has version 8, while the actual `_journal.json` diff shows version `"7"` for idx 3 and idx 4 (matching all prior entries). The journal itself is consistent; the audit narrative appears to contain a typo. Recommend correcting the narrative or confirming the intended version value at commit time. This does not affect migration ordering (driven by `idx`).

---

## G. Unnecessary or suspicious files

**Suspicious: none.** Every file in the inventory is explainable as (a) a BLOCK fix, (b) its generated counterpart, (c) a test guarding the fix, (d) Prettier normalisation, or (e) an audit artifact. No binaries, no `.env` files, no stray build output (`dist/` is not in the diff), no dependency additions, and no credential material were found.

**Unnecessary-but-harmless / human-choice items:**

- `pnpm-lock.yaml` (#36): 6,893 changed lines of quote normalisation with zero version changes. Not harmful, but it obscures review and will conflict easily. The human should either commit it (accepting the churn once) or revert it and pin the formatting discrepancy as a known cosmetic issue. Do not let it ride along undecided.
- Formatting-only files (#5, #6, #7, #31–35): safe, but ideally the project adopts a committed Prettier config and lands formatting in its own commit. For this release they may ride along; they do not need to.
- Audit artifacts (#37, #38, and this report): valuable process records. Committing them to the repo root is optional; if committed, consider that they describe a point-in-time tree and will stale quickly.
- `test-utils.mjs` change (#30): did not achieve its apparent goal (OBS-4 persists) but is defensive and harmless; keeping or dropping it is immaterial.

**Generated artifacts that ARE necessary:** #12–22 must be committed with the hand-written changes. Treating generated files as "unnecessary" here would break typecheck and the Settings page (`useDeleteCompetition`). They carry the orval "do not edit manually" header and match the OpenAPI diff.

---

## H. Final recommendation and verdict

### Verification of the five resolved BLOCKs (re-checked in code)

| Block                              | Verdict           | Code evidence                                                                                                                                                                         |
| ---------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BLOCK-1 `supportLevel` end to end  | ✅ Still resolved | `gaps.ts` computation (deterministic + merge), `intel.ts` schema column default `MISSING`, `0004` SQL, `routes/intel.ts` mapping, OpenAPI required field, regenerated Zod/React types |
| BLOCK-2 Migration registration     | ✅ Still resolved | `_journal.json` idx 3 and idx 4 present; 0004 SQL idempotent and additive                                                                                                             |
| BLOCK-3 `DELETE /competitions/:id` | ✅ Still resolved | Owner-scoped handler with schema-parsed response; Settings danger zone wired with query invalidation                                                                                  |
| BLOCK-4 Ad-hoc `POST /tasks`       | ✅ Still resolved | Validated handler with owner check, latest-plan requirement, verification recomputation, 201 + `CreateTaskResponse`                                                                   |
| BLOCK-5 Machine evidence rendering | ✅ Still resolved | `EvidencePanel` machine branch + `--machine` class + CSS rule; contract enum admits `machine`                                                                                         |

### Recommendation

Approve the change set for commit **subject to the conditions below**. The engineering content is sound, security controls are intact, and regression evidence is strong. The conditions exist because two items require an explicit human decision (lockfile, audit-artifact inclusion) and two are hygiene items that are cheap to settle now rather than later. None requires further code changes.

**Conditions:**

1. **Commit generated files together with hand-written code.** Files #1–4, #8–11, and #23–25 must land in the same commit (or the same PR merge unit) as #12–22. Splitting them breaks typecheck and the frontend build.
2. **Decide the lockfile explicitly.** Either commit the quote-normalised `pnpm-lock.yaml` (#36) as accepted one-time churn, or revert it before committing the rest. Do not leave it ambiguous in the tree. (Verified: zero dependency version changes either way.)
3. **Settle OBS-6 before the next `drizzle-kit generate`.** Generate the missing 0003/0004 snapshots, or record an explicit decision to defer. Not a blocker for this commit.
4. **Correct the journal-version narrative.** Confirm idx 4 version `"7"` in `_journal.json` is intended and fix the "version 8" statement in `FINAL_AUDIT_REPORT.md`, or note the discrepancy in the commit/PR description.
5. **Monitor OBS-4 in CI.** If the machine-evidence teardown hang causes timeouts under the 20-minute CI budget, open a follow-up; it is not a release blocker.
6. **Decide audit-artifact inclusion.** Choose whether `FINAL_AUDIT_REPORT.md`, `FINAL_RELEASE_READINESS.md`, and this review are committed to the repo root or kept as external records. Either is acceptable; leaving them untracked by accident is not.
7. **Run the full CI pipeline on the PR before merge** (typecheck, Prettier, tests, build, `pnpm audit`, gitleaks) as the final gate. This review is inspection-only and did not re-execute tests; CI execution on the exact committed tree is the appropriate substitute.

### Verdict

**APPROVE WITH CONDITIONS**

Conditions 1, 2, and 7 should be satisfied before merge; conditions 3–6 may be satisfied in the PR description or an immediate follow-up. Nothing in this change set justifies rejection, and nothing requires further application-code modification. All work remains local and uncommitted pending the human's commit decision; no staging, pushing, merging, deployment, or production database change was performed during this review.
