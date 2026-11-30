<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Admin removes sightings (S-10)

- **Plan**: context/changes/admin-remove-sightings/plan.md
- **Scope**: Phase 5 of 5
- **Reviewed phases**: 5
- **Date**: 2026-11-30
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Phase 5 landed in `e001958`. Later edits to its docs came in `93270fe` (review fixes) and `f4f833a` (5.4). Every planned item is present: `admin-remove-sighting.spec.ts`, the `test-stack.md` credentials line, `Api/CLAUDE.md`, `Frontend/CLAUDE.md` and `test-plan.md`. The `PigeonWatch/CLAUDE.md` update is not listed in the plan, but it is the usual built-slice update, and every claim in it matches the code. The doc claims were checked against the code at HEAD: the visibility table, the bootstrap behaviour, the factory helpers, the kitchen-sink cells and the label keys all match, apart from F6. Success criteria: 5.1 and 5.2 passed at `e001958`. Running them again after `93270fe` is pending, because it needs the local API. 5.3 and 5.4 are checked, and 5.4 was confirmed in production on 2026-11-30.

## Findings

### F1 — Revocation steps leave the admin setting in place, so the role comes back

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: context/deployment/deploy-plan.md:137, PigeonWatch/Api/CLAUDE.md (Admin role and sighting removal, "Bootstrap from configuration")
- **Detail**: The note says to revoke the role by deleting the `USER_ROLE` row. It does not say to remove the `Moderation__AdminEmails__N` app setting first. `AdminRoleBootstrapper` grants the role again on every API start, and the F1 plan restarts after each idle sleep, so a revoked admin gets the role back within hours. `Api/CLAUDE.md` has the same gap ("revoking needs SQL on `USER_ROLE`").
- **Fix**: Document the order: remove or replace the app setting, delete the `USER_ROLE` row, restart, and note that tokens already issued keep the role for up to 1 hour. Put it in both docs.
- **Decision**: FIXED

### F2 — Rollback note makes the export optional and gives no re-apply step or migration order

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: context/deployment/deploy-plan.md:135
- **Detail**: Rolling back `AddSightingRemoval` makes every removed sighting, which may be abusive content, visible to everyone again. The note says to export the removed rows only "if they must be re-applied", and it gives no step to re-apply them. It also leaves out two things. `AddSightingRemoval` must be rolled back before `AddRoles`. And the `Down` of `AddRoles` drops `ROLE` and `USER_ROLE`, so a rollback of both removes the admin role until the bootstrap runs again after a forward migration.
- **Fix**: Make the export a required step, add the re-apply `UPDATE` (by `ID`, after migrating forward again), and state the rollback order and what the `AddRoles` down migration drops.
- **Decision**: FIXED

### F3 — E2E helpers copied into a third spec

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Pattern Consistency
- **Location**: PigeonWatch/Frontend/tests/e2e/admin-remove-sighting.spec.ts:3-49, 87-100
- **Detail**: Five pieces are copied word for word from `sighting-edit.spec.ts:3-30, 56-67`, and they already exist in `sighting-messages.spec.ts`, where `apiResponse` is called `threadResponse`:
  - `emptyStorageState`
  - `apiResponse`
  - `openFreshPage`
  - `register`
  - the 12-line report-a-sighting sequence

  The new `logIn` copies the retry loop from `auth.setup.ts:12-21`. A change to the register, login or report form now needs the same edit in 3–4 files.
- **Fix A ⭐ Recommended**: Queue a follow-up to move these into `tests/e2e/helpers/`, for example `session.ts` and `sightings.ts`, and use them from all specs.
  - Strength: Keeps this branch to docs and small fixes. The follow-up can run the full E2E suite once, after the refactor.
  - Tradeoff: The copies stay until the follow-up lands. S-11 will probably add a fourth.
  - Confidence: HIGH — the duplication is mechanical, and the follow-up file already exists.
  - Blind spot: None significant.
- **Fix B**: Extract the helpers now and update all three specs and `auth.setup.ts`.
  - Strength: S-11 starts from shared helpers.
  - Tradeoff: Touches two specs outside this change. The full E2E suite has to pass before the archive PR.
  - Confidence: MED — the refactor is simple, but it needs the local API and the admin credentials to verify.
  - Blind spot: The specs may differ slightly in waits that make one shared helper harder to write.
- **Decision**: FOLLOW-UP (Fix A, queued in follow-ups/review-fixes.md)

### F4 — Unbounded login retry can lock the persistent admin account

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/tests/e2e/admin-remove-sighting.spec.ts:36-43
- **Detail**: The `toPass()` login loop has no timeout of its own, so it retries until the 30 s test timeout. With a wrong `E2E_ADMIN_PASSWORD` that is about 6 failed logins. Identity locks an account after 5 failures for 5 minutes (`AccountServiceCollectionExtensions.cs:21-22`), so the admin stays locked out even after the password is fixed. `auth.setup.ts:20` has the same loop.
- **Fix**: Stop retrying when the invalid-credentials alert appears (or give `toPass` intervals that stay under 5 attempts), and fail with a message that names `E2E_ADMIN_PASSWORD`.
- **Decision**: FIXED

### F5 — Marker absence is asserted before markers render

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/tests/e2e/admin-remove-sighting.spec.ts:142
- **Detail**: `toHaveCount(0)` on the removed sighting's marker runs right after the nearby response arrives, before the map renders its markers. It would pass even if the marker were shown. The check that the nearby response leaves out the id (line 141) is the real proof.
- **Fix**: Before asserting the count, wait until the map has rendered, for example the map container or another sighting's marker. Otherwise remove the assertion.
- **Decision**: FIXED (waits until the map shows one marker per nearby item, then asserts the removed one is absent)

### F6 — Kitchen-sink doc lists three of the four edit modes

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: PigeonWatch/Frontend/CLAUDE.md:31, :128
- **Detail**: The Kitchen sink bullet says `get()` returns "the editable own sighting with a photo, the locked one or someone else's, chosen by its `edit` mode". `cell-stubs.ts:61` has a fourth mode, `EditMode = 'editable' | 'locked' | 'notOwner' | 'removed'`, which `edit-removed` uses. The S-10 `CellStubs` sentence at line 128 doesn't mention it either.
- **Fix**: Add "or the reporter's removed one" to line 31, and add the `edit` mode `removed` to the CellStubs sentence at line 128.
- **Decision**: FIXED
