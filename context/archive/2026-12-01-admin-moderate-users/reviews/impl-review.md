<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Admin Moderates Users (S-11)

- **Plan**: context/changes/admin-moderate-users/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6, 7
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

## Success criteria evidence

- `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`: 0 errors. It was built to an isolated artifacts path because the running local API host locks `WebApi.Host/bin`. The 4 warnings (NU1603, CS8602, CS4014) are all in files this branch does not touch.
- `dotnet ef migrations has-pending-model-changes`: no changes.
- ArchitectureTests: 44/44 passed. UnitTests: 891/891 passed. IntegrationTests: 295/295 passed.
- `npm test -- --watch=false`: 104 files and 1550 tests passed.
- `npm run build`: passed. The initial total is 566.62 kB, against a warning budget of 570 kB (see F3).
- E2E (`npx playwright test`): not re-run by this review, because it needs the `E2E_ADMIN_*` admin account. The plan's Progress records it green at 8fa7595.
- Manual items 1.7 to 7.5 are all checked with commit SHAs. The amendments made during phase 6 manual verification are written into the plan, which is evidence that the manual pass took place.

## Findings

### F1 — Login timing reveals the ban state to a wrong-password caller

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Api/DependencyInjection/PigeonWatchEndpointRouteBuilderExtensions.cs:55
- **Detail**: For a banned account that is not locked out, the filter runs `CheckPasswordAsync` first. With a wrong password the request then falls through to `next`, where `PasswordSignInAsync` hashes the password again. So a banned account costs two password hashes and any other existing account costs one. The response bodies are identical and `UserBanLoginContractTests` pins that. The response time still roughly doubles, so anyone who knows an email can tell whether that account is banned. Lockout accounting is correct: `CheckPasswordAsync` does not count a failure, and the fall-through counts it once.
- **Fix A ⭐ Recommended**: On the banned branch, check the password only once. On a wrong password, call `userManager.AccessFailedAsync(user)` and return the same Failed or LockedOut problem Identity returns, without calling `next`.
  - Strength: Removes the extra hash only on the banned path, so login cost stays the same for everyone else.
  - Tradeoff: Copies Identity's failure response shape and lockout accounting into the filter, and those can drift on framework upgrades.
  - Confidence: MED. `UserBanLoginContractTests` and `AuthEventLoggingTests` would catch a shape mismatch, but the lockout transition must be re-tested.
  - Blind spot: Not verified that Identity's bearer `Failed` result can be reproduced byte for byte outside `PasswordSignInAsync`.
- **Fix B**: Run `CheckPasswordAsync` for every existing, not-locked-out user before the ban lookup, so banned and unbanned accounts cost the same.
  - Strength: A small edit that keeps calling `next` exactly as today.
  - Tradeoff: Every login of an existing user pays a second password hash, and login is rate-limited and CPU-bound.
  - Confidence: HIGH. It is a reordering of existing calls.
  - Blind spot: The difference between an existing and an unknown account remains, because Identity's baseline already has it.
- **Decision**: FIXED via Fix A. The red test `UserBanLoginContractTests.Wrong_password_of_a_banned_user_is_verified_once_like_any_member` (with `CountingPasswordHasher`) failed with 2 verifications against 1, and passes after the fix. The 44 login, ban, lockout and auth-logging tests are green, including the byte-for-byte body comparison and the lockout test. `Api/CLAUDE.md` and the plan's login contract are updated.

### F2 — The ban write and the security-stamp rotation are two separate commits

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Api/BusinessLogic/Services/UserModerationService.cs:44-45
- **Detail**: `userBanRepository.BanAsync` saves first, then `RotateSecurityStampAsync` loads the user and calls `UpdateSecurityStampAsync`, which checks `ConcurrencyStamp`. If the user row changes in between (for example a login attempt updating `AccessFailedCount`), the rotation throws `InvalidOperationException` (`UserModerationRepository.cs:39-40`). The admin then gets a 500, but the ban is already saved and the stamp has not rotated. The user's refresh tokens stay valid: `BanGateFilter` still blocks every MVC call, but a refresh still returns new tokens. If the admin retries, they create a second ban row.
- **Fix A ⭐ Recommended**: Wrap the ban write and the stamp rotation in one `db.Database.BeginTransactionAsync` (both use the scoped `PigeonWatchDbContext`), so a failed rotation rolls the ban back and the admin's retry is clean.
  - Strength: The ban and the token revocation become all-or-nothing, which is the plan's "every ban rotates the target's security stamp" rule.
  - Tradeoff: It needs a transaction seam that the service can call (a repository method or a unit-of-work helper in `Data`), which is a new pattern in this codebase.
  - Confidence: MED. The shared scoped context is reported by the review agent and not re-checked here.
  - Blind spot: The transaction behaviour on SQLite in the integration tests has not been checked.
- **Fix B**: Rotate the stamp first, then write the ban.
  - Strength: A two-line reorder. A failure after the rotation only signs the user out, which is harmless.
  - Tradeoff: A concurrency failure on the rotation still returns a 500 to the admin, who has to retry.
  - Confidence: HIGH. Simple reorder.
  - Blind spot: None significant.
- **Decision**: FIXED via a revised Fix A. During triage it turned out the explicit transaction would throw in production, because `EnableRetryOnFailure` rejects user-started transactions, and the SQLite tests would not show it. Instead, `UserBanRepository.BanAsync` writes a new `SECURITY_STAMP` and `CONCURRENCY_STAMP` on the tracked user row in the same `SaveChangesAsync` as the lift and the insert. `UserModerationRepository.RotateSecurityStampAsync` and its `UserManager` dependency were removed. Two red tests, `UserModerationRepositoryTests.Ban_rotates_the_security_stamp_and_the_concurrency_stamp_with_the_ban_row` and `Ban_writes_nothing_when_the_user_changed_after_it_was_read`, failed before the fix and pass after it. In `UserModerationServiceTests`, the ban test no longer expects the separate rotation call. Results: unit 893/893, architecture 44/44, integration 296/296 (including the refresh-401-after-ban contract). `Api/CLAUDE.md` and the plan are updated.

### F3 — Initial bundle budget raised from 550 kB to 570 kB without a plan bullet

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: PigeonWatch/Frontend/angular.json:77
- **Detail**: The plan says only to check the build against the budget and record the size. The `initial` `maximumWarning` went up to 560 kB in phase 5 and to 570 kB in phase 6, and the build now sits at 566.62 kB, leaving 3.4 kB of headroom. The raise is recorded in `Frontend/CLAUDE.md`, but no plan bullet allows it, and the next feature will hit the warning again.
- **Fix**: Add a plan addendum that accepts the 570 kB budget and states which moderation code belongs in the initial chunk (warning banner, moderation API, pending-warning service), or move those parts behind a lazy boundary.
- **Decision**: FIXED. A plan addendum in Phase 5 §3 accepts the 570 kB `initial` warning budget and lists the moderation code that belongs in the initial chunk and what stays lazy. A feature that would cross 570 kB must trim the chunk or justify a raise in its own plan.

### F4 — Concurrent bans can leave two active ban rows

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Api/Data/Repositories/UserBanRepository.cs:27
- **Detail**: `BanAsync` reads the active bans, lifts them and inserts the new one. Two admins banning at the same moment both read "no active ban" and both insert, and there is no filtered unique index on `USER_BAN(USER_ID) WHERE LIFTED_AT IS NULL`. The reads tolerate it: `GetActiveBanAsync` takes the newest ban and unban lifts all of them. Only the ban history shows the duplicate.
- **Fix**: Accept as is for the MVP, or add a filtered unique index with the catch-and-retry already used in `AdminThreadRepository`.
- **Decision**: FIXED, closed by the F2 change and pinned by a test. `BanAsync` now writes the user's concurrency stamp in the same save, so a second concurrent ban of the same member fails with `DbUpdateConcurrencyException` and nothing written. The losing admin gets a 500 and retries. The test `UserModerationRepositoryTests.A_concurrent_second_ban_of_the_same_user_writes_nothing_and_leaves_one_active_ban` passes now and fails against the pre-F2 repository ("No exception was thrown"). No filtered unique index was added.

### F5 — An acknowledged warning can come back, and sign-in fetches the general config again

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/core/moderation/warning-banner/warning-banner.ts:57
- **Detail**:
  - After an acknowledge, the banner (`warning-banner.ts:57`) and `admin-thread.ts:322-324` call `ConfigurationService.loadGeneral()` directly. Nothing orders that call against an in-flight throttled `refreshGeneral()` from `PendingWarningService`. If the older refresh lands last, the acknowledged warning comes back until the next refresh. Acknowledging it again is idempotent on the server.
  - `loadGeneral` also skips the same-user guard that `refreshGeneral` has.
  - Separately, `app.ts:86-96` calls `start()` on sign-in, and the NavigationEnd that follows login fires a leading `navigated()` fetch. That is one extra `GET configuration/general` per sign-in, against the plan's "never on sign-in". `UnreadCountService` is wired the same way, so the effect is harmless.
- **Fix**: Route the acknowledge reloads through `PendingWarningService.refresh()`, whose `switchMap` cancels the in-flight refresh.
- **Decision**: FIXED, differently: at the source rather than through `refresh()`, because routing through `refresh()` would have ended the banner's busy state before the acknowledged warning disappeared. `ConfigurationService` keeps a generation counter that `loadGeneral` and `clearGeneral` bump. `refreshGeneral` captures it at subscribe time (`defer`) and drops a stale answer, keeping the same-user guard. The red spec `PendingWarningService › does not let an older refresh overwrite a newer load of the general config` failed and now passes; the core, admin-thread and app specs are 283/283 green. `Frontend/CLAUDE.md` is updated. The extra `GET configuration/general` after sign-in is ACCEPTED: it is harmless and wired like `UnreadCountService`.

### F6 — The ban dialog's end-date validator accepts an Invalid Date

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/features/admin/admin-user-page/ban-dialog/ban-dialog.ts:109
- **Detail**: For a NaN date, `endDate.getTime() < this.minDate.getTime()` is false, so the date passes validation. `endOfLocalDayInstant(...).toISOString()` would then throw a `RangeError` in `submit()`. This is only latent today, because typing and pasting are blocked and the adapter returns an invalid date only from parsed text. The time-zone conversion itself is correct.
- **Fix**: Treat `Number.isNaN(endDate.getTime())` as `dateRequired` in the validator.
- **Decision**: DISMISSED, not reachable. `MatDatepickerInput` passes the adapter's parse result through `getValidDateOrNull`, so unreadable text reaches the form as `null` and fails as `dateRequired`. The validator never sees an Invalid Date. The regression spec `BanDialog › treats a date the field cannot read as missing and sends nothing` was added and passes without a code change. No validator change was made.

### F7 — A member with no admin thread logs at Information on every inbox poll

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: PigeonWatch/Api/WebApi/Controllers/AdminThreadController.cs:107
- **Detail**: The messages page calls `GET admin-thread` on load, on reload and on every unread-count change. Most members have no thread, so `NotFoundForOwnAdminThread()` (`FailureLoggingControllerBase.cs:60-65`) logs "The admin conversation of the current user was not found" each time. That 404 is the normal state for most members, not a failure, so the logs fill with noise.
- **Fix**: Log this case at Debug, or keep it out of failure logging, and leave the 404 contract unchanged.
- **Decision**: FIXED. `AdminThreadController.Get` answers `AdminThreadNotFound` through the new `NotFoundForMissingOwnAdminThread()`, which logs at Debug. The other member routes keep `NotFoundForOwnAdminThread()` at Information, and the 404 is unchanged. The logging contract `AdminThreadContractTests.Failures_are_logged_at_the_mapped_levels` changed first, because the requirement changed: `GET admin-thread` logs nothing at Information or above, and a reply without a thread stays at Information. It went red, then green. `Api/CLAUDE.md` is updated.

### F8 — Two unplanned API behaviours

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: PigeonWatch/Api/Data/Repositories/AdminThreadRepository.cs:189; PigeonWatch/Api/WebApi/Controllers/AdminUsersController.cs:181
- **Detail**: Both behaviours are in neither the original nor the amended plan.
  - An admin's own conversation is left out of the admin unread count and of `admin/threads` (`Thread.UserId != excludedUserId`). This only matters for a member who had a thread and was later promoted. It is documented in `Api/CLAUDE.md` and unit-tested.
  - `SenderNotFound` maps to 401 on admin message posts, following the S-08 pattern.
- **Fix**: Record both in a plan addendum, so the plan stays the source of truth for archive and later reviews.
- **Decision**: FIXED. Both behaviours are recorded as plan addenda: `SenderNotFound` → 401 in the Phase 3 status mapping, and the exclusion of the caller's own conversation in the Phase 4 `GET admin/threads` contract, which also covers the admin unread count.

### F9 — The admin unread count counts across every admin message on each poll

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Api/Data/Repositories/AdminThreadRepository.cs:185
- **Detail**: `CountUnreadForAdminsAsync` counts `AdminMessages` joined with `Thread` across all threads, filtered on `SenderId == Thread.UserId` and on `CreateDate > AdminLastReadAt`. No index supports that filter, and it runs on every unread-count poll by an admin. The per-request `BanGateFilter` `EXISTS` is indexed and was accepted by the plan. Admin search also has no length limit on `query`, but the endpoint is admin-only and EF escapes the LIKE wildcards. Both are fine at MVP scale.
- **Fix**: Accept for now. If the admin poll shows up in measurements, keep a per-thread unread flag or count on `ADMIN_THREAD`.
- **Decision**: ACCEPTED as an MVP-scale limitation. The trigger to revisit is the admin unread-count poll showing up in measurements; the remedy then is a per-thread unread flag or count on `ADMIN_THREAD`. The admin search `query` length stays uncapped (admin-only, wildcards escaped).

### F10 — No controller unit tests for the three new admin controllers

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: PigeonWatch/Api/UnitTests/ (AdminUsersController, AdminThreadsController, AdminThreadController)
- **Detail**: Most controllers with failure-mapping logic have `UnitTests/*ControllerTests.cs` (Sightings, SightingThreads, SightingComments, Threads, Account). The admin controllers are covered only by the integration contract tests and the shared `ControllerFailureLoggingTests`. The convention is not universal, since `ConfigurationController` has none either. Branches such as `SenderNotFound` → 401 and `AdminThreadNotFound` versus `UserNotFound` have no unit-level pin.
- **Fix**: Add `AdminUsersControllerTests` and `AdminThreadControllerTests` for the failure-mapping branches, following `ThreadsControllerTests`.
- **Decision**: FIXED. Added `UnitTests/AdminUsersControllerTests.cs` (10 cases) and `UnitTests/AdminThreadControllerTests.cs` (6 cases), following `ThreadsControllerTests`. They pin: the role claim passed to the service, `NotAdmin` → 403 at Warning, `UserNotFound` → 404 at Information, `SenderNotFound` → 401 at Warning, `AdminThreadNotFound` → 404 at Information on mark-read and reply and at Debug on `GET admin-thread`, `MessageNotFound` → 404, `CannotModerateAdmin` and `CannotModerateSelf` → 400 at Warning, `NotAWarning` → 400 at Warning, blank text or reason → 400 with no log, `Cache-Control: private, no-store`, and a missing user-id claim → 401 without a service call. These pin existing behaviour, so they passed from the start. `AdminThreadsController` (a single list action) stays covered by its contract tests. Unit tests: 910/910.
