# HackathonOS — Stage 6: Conditional Approval Checklist

**Source:** `HUMAN_CODE_REVIEW.md` (Stage 5)
**Verdict:** APPROVE WITH CONDITIONS
**Date:** 2026-12-10

> **Restriction reminder:** This checklist is inspection-only. No application code, existing files, or databases are modified. No staging, committing, pushing, merging, or deploying occurs.

---

## All 7 Conditions (extracted verbatim from H. Recommendation)

| #   | Condition                                                                                                                                                                                                                                                               | Pre-merge?        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1   | **Commit generated files together with hand-written code.** Files #1–4, #8–11, and #23–25 must land in the same commit (or the same PR merge unit) as #12–22. Splitting them breaks typecheck and the frontend build.                                                   | ✅ Yes            |
| 2   | **Decide the lockfile explicitly.** Either commit the quote-normalised `pnpm-lock.yaml` (#36) as accepted one-time churn, or revert it before committing the rest. Do not leave it ambiguous in the tree. (Verified: zero dependency version changes either way.)       | ✅ Yes            |
| 3   | **Settle OBS-6 before the next `drizzle-kit generate`.** Generate the missing 0003/0004 snapshots, or record an explicit decision to defer. Not a blocker for this commit.                                                                                              | ❌ No (follow-up) |
| 4   | **Correct the journal-version narrative.** Confirm idx 4 version `"7"` in `_journal.json` is intended and fix the "version 8" statement in `FINAL_AUDIT_REPORT.md`, or note the discrepancy in the commit/PR description.                                               | ❌ No (follow-up) |
| 5   | **Monitor OBS-4 in CI.** If the machine-evidence teardown hang causes timeouts under the 20-minute CI budget, open a follow-up; it is not a release blocker.                                                                                                            | ❌ No (follow-up) |
| 6   | **Decide audit-artifact inclusion.** Choose whether `FINAL_AUDIT_REPORT.md`, `FINAL_RELEASE_READINESS.md`, and this review are committed to the repo root or kept as external records. Either is acceptable; leaving them untracked by accident is not.                 | ❌ No (follow-up) |
| 7   | **Run the full CI pipeline on the PR before merge** (typecheck, Prettier, tests, build, `pnpm audit`, gitleaks) as the final gate. This review is inspection-only and did not re-execute tests; CI execution on the exact committed tree is the appropriate substitute. | ✅ Yes            |

---

## Detailed Analysis per Condition

### Condition 1: Commit generated files together with hand-written code

| Aspect                                          | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | The 11 generated files (#12–22: Zod types, React hooks, barrel exports) must be included in the same commit/PR as their hand-written sources (#1–4, #8–11, #23–25).                                                                                                                                                                                                                                                                                  |
| **Why is it required?**                         | The generated types are direct derivations of the OpenAPI contract (#11). The server routes (`competitions.ts`, `intel.ts`, `evidence.ts`) import `safeParse` validators from the Zod generated file (#12). The Settings page (`settings.tsx`) imports `useDeleteCompetition` from the React generated file (#21). Without the generated files, typecheck fails (`pnpm typecheck`) and the frontend build breaks (`useDeleteCompetition` undefined). |
| **What happens if we skip it?**                 | CI typecheck fails immediately. The PR cannot pass its gate. The frontend will not compile. The deployed artifact (if somehow pushed) would crash at runtime on the Settings page and any route using the new schemas.                                                                                                                                                                                                                               |
| **Does it require code changes?**               | No. The generated files already exist in the working tree (untracked). The action is purely a commit/PR composition decision: include them together.                                                                                                                                                                                                                                                                                                 |
| **Can it be verified without modifying files?** | Yes. Run `pnpm typecheck` on a tree that includes both sets — it passes. Run it on a tree missing the generated files — it fails. No edits needed to verify.                                                                                                                                                                                                                                                                                         |

**Classification:** **Mandatory before merge** (also mandatory before any meaningful commit, since a partial commit breaks the build).

---

### Condition 2: Decide the lockfile explicitly

| Aspect                                          | Answer                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | Make an explicit decision on `pnpm-lock.yaml`: either (a) commit the 6,893-line quote-normalisation diff as accepted churn, or (b) `git checkout pnpm-lock.yaml` to revert it before committing the rest.                                                                                                                                                                                      |
| **Why is it required?**                         | The lockfile diff is pure formatting (single→double quotes on package keys and catalog refs) with **zero dependency version changes** (verified in TASK F). However, 6,893 changed lines obscure the real diff, will conflict on every subsequent PR, and commit history noise is permanent. An undecided lockfile left in the working tree creates ambiguity for reviewers and future merges. |
| **What happens if we skip it?**                 | If committed unintentionally: permanent noise, conflict magnet, no semantic benefit. If reverted unintentionally: the formatting discrepancy remains as an untracked local difference, which is confusing but harmless. Either way, the _decision_ must be explicit to avoid accidental inclusion/exclusion.                                                                                   |
| **Does it require code changes?**               | No. Either `git add pnpm-lock.yaml` (commit) or `git checkout pnpm-lock.yaml` (revert). Both are git operations on an existing file; no application code is touched.                                                                                                                                                                                                                           |
| **Can it be verified without modifying files?** | Yes. `git diff pnpm-lock.yaml` shows the quote-only churn. `pnpm install --frozen-lockfile` succeeds either way because versions are identical.                                                                                                                                                                                                                                                |

**Classification:** **Mandatory before merge** (decision must be recorded in the PR; the actual git action happens at commit time).

---

### Condition 3: Settle OBS-6 before the next `drizzle-kit generate`

| Aspect                                          | Answer                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | Generate Drizzle meta snapshots for migrations 0003 (`add_team_collaboration`) and 0004 (`add_research_gap_support_level`), or explicitly record a decision to defer (e.g., in PR description or a follow-up issue).                                                                                |
| **Why is it required?**                         | The `meta/` directory currently has snapshots only for 0000–0002. Without 0003/0004 snapshots, a future `drizzle-kit generate` may produce confusing drift output or attempt to regenerate the hand-written SQL. The migrations are already applied and idempotent; this is purely tooling hygiene. |
| **What happens if we skip it?**                 | No immediate failure. The next developer running `drizzle-kit generate` will see "unrecognised migrations" and may waste time investigating or accidentally regenerate them. Low risk, but avoidable friction.                                                                                      |
| **Does it require code changes?**               | Yes, but **not now**. Running `drizzle-kit generate` creates new snapshot files under `lib/db/drizzle/meta/`. This can be done in a follow-up commit/PR.                                                                                                                                            |
| **Can it be verified without modifying files?** | Yes. `ls lib/db/drizzle/meta/` shows the current snapshot coverage. The condition is satisfied by either generating snapshots later or documenting "deferred" in the PR.                                                                                                                            |

**Classification:** **Optional / human decision** (follow-up item; not a blocker for this merge).

---

### Condition 4: Correct the journal-version narrative

| Aspect                                          | Answer                                                                                                                                                                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | The `FINAL_AUDIT_REPORT.md` states journal entry idx 4 has version 8. The actual `_journal.json` shows version `"7"` for both idx 3 and idx 4 (consistent with prior entries). Either correct the audit report, or note the discrepancy in the PR description.                    |
| **Why is it required?**                         | The journal file itself is internally consistent (all entries at version 7). The mismatch is a documentation typo in the audit narrative. It does not affect migration ordering (driven by `idx`, not `version`), but leaving it uncorrected seeds confusion for future auditors. |
| **What happens if we skip it?**                 | Minor documentation drift. No functional impact. Future readers of the audit report may question the journal integrity.                                                                                                                                                           |
| **Does it require code changes?**               | Yes, but trivial: edit `FINAL_AUDIT_REPORT.md` (an untracked audit artifact) to say version 7, or add a PR comment clarifying. The journal file itself is correct and should not be changed.                                                                                      |
| **Can it be verified without modifying files?** | Yes. `cat lib/db/drizzle/meta/_journal.json                                                                                                                                                                                                                                       | jq '.entries[] | select(.idx==4)'` confirms version 7. Compare to the audit report text. |

**Classification:** **Optional / human decision** (follow-up; can be a PR comment).

---

### Condition 5: Monitor OBS-4 in CI

| Aspect                                          | Answer                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | Watch the CI runtime for the `machine-evidence.test.mjs` file-level teardown hang (exit 124 / cancelled). If it causes the CI job to exceed the 20-minute budget, open a follow-up issue/PR to investigate.                                               |
| **Why is it required?**                         | The hang is a Node `--experimental-strip-types` test-runner quirk; all 4 assertions pass. The `closeAllConnections()` mitigation (#30) did not cure it. It is not a product bug, but it consumes CI time. If the timeout margin is tight, it could flake. |
| **What happens if we skip it?**                 | If CI has ample headroom: nothing. If CI is near the 20-minute limit: occasional timeout failures that mask real issues. Low probability, but monitoring is free.                                                                                         |
| **Does it require code changes?**               | No code change now. If it becomes a problem, a follow-up may adjust test timeouts, runner flags, or teardown logic.                                                                                                                                       |
| **Can it be verified without modifying files?** | Yes. Observe CI logs for the specific test file; the "cancelled" status with 0 failures is the signature.                                                                                                                                                 |

**Classification:** **Optional / human decision** (operational monitoring; not a merge gate).

---

### Condition 6: Decide audit-artifact inclusion

| Aspect                                          | Answer                                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | Choose whether to commit `FINAL_AUDIT_REPORT.md`, `FINAL_RELEASE_READINESS.md`, and `HUMAN_CODE_REVIEW.md` to the repo root, or keep them as external records (e.g., in a `docs/audit/` folder, a gist, or the PR description).                               |
| **Why is it required?**                         | These are point-in-time process artifacts. If committed, they become part of the repo history and will stale. If left untracked by accident, they may be lost or cause confusion about whether they were reviewed. An explicit decision avoids both outcomes. |
| **What happens if we skip it?**                 | Accidental loss (if the working tree is cleaned) or accidental commitment (if a broad `git add .` is used). Either is suboptimal.                                                                                                                             |
| **Does it require code changes?**               | Only `git add` or a deliberate `gitignore`/move decision. No application code.                                                                                                                                                                                |
| **Can it be verified without modifying files?** | Yes. `git status` shows their current untracked state. The decision is a human choice.                                                                                                                                                                        |

**Classification:** **Optional / human decision** (process hygiene; not a merge gate).

---

### Condition 7: Run the full CI pipeline on the PR before merge

| Aspect                                          | Answer                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What is required?**                           | Execute the complete CI suite on the exact PR commit: typecheck, Prettier, all tests (backend 15 files, frontend, ClerkLoader), build, `pnpm audit`, gitleaks.                                                                                                                         |
| **Why is it required?**                         | Stage 5 was inspection-only; it relied on prior test evidence (`FINAL_AUDIT_REPORT.md`) but did not re-run tests against the _final committed tree_. The CI run on the PR is the authoritative gate that the composed commit (including Conditions 1 and 2 decisions) actually passes. |
| **What happens if we skip it?**                 | A PR could be merged that fails typecheck (if generated files are missing), fails Prettier (if lockfile decision introduces formatting drift), or has a flaky test. The inspection review is not a substitute for CI execution.                                                        |
| **Does it require code changes?**               | No. It is a CI execution action. If CI fails, fixes would be required, but the condition itself is "run CI and ensure green".                                                                                                                                                          |
| **Can it be verified without modifying files?** | Yes — the verification _is_ the CI run. No local file changes needed to verify; the pipeline runs on the PR.                                                                                                                                                                           |

**Classification:** **Mandatory before merge** (the final gate; cannot be satisfied locally).

---

## Safest Resolution Order

| Order | Condition                                     | Timing                        | Rationale                                                                                               |
| ----- | --------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1     | **Condition 2: Decide lockfile**              | Before composing the commit   | The lockfile decision changes what gets committed. Decide first, then `git add`/`checkout` accordingly. |
| 2     | **Condition 1: Include generated files**      | At commit composition         | Ensure all 11 generated files (#12–22) are staged alongside their hand-written sources.                 |
| 3     | **Condition 4: Note journal-version**         | In PR description             | Trivial to add a clarifying sentence; removes a future confusion vector.                                |
| 4     | **Condition 6: Note audit-artifact decision** | In PR description             | One line: "Audit artifacts kept external" or "Committed to docs/audit/".                                |
| 5     | **Condition 3: Note OBS-6 follow-up**         | In PR description             | "Snapshots for 0003/0004 to be generated in follow-up" or "Deferred".                                   |
| 6     | **Condition 5: Note OBS-4 monitoring**        | In PR description             | "Machine-evidence teardown hang monitored; no action needed unless CI timeouts."                        |
| 7     | **Condition 7: Run full CI**                  | After PR opened, before merge | The ultimate gate. All prior conditions are structural/compositional; this validates the result.        |

**Total required before merge:** Conditions 1, 2, 7 (explicit in review).
**Total recommended in PR description:** Conditions 3, 4, 5, 6 (cheap, prevents future questions).

---

## Sign-off

| Role           | Name | Decision                                                 | Date |
| -------------- | ---- | -------------------------------------------------------- | ---- |
| Human reviewer |      | ☐ Approve with conditions / ☐ Request changes / ☐ Reject |      |

> This checklist does not modify any file. It records the human's decision on the 7 conditions from `HUMAN_CODE_REVIEW.md`. All work remains local and uncommitted until the human acts.
