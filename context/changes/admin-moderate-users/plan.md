# Admin Moderates Users (S-11) Implementation Plan

## Overview

As the admin, a user can message, warn or ban another user (PRD FR-018, roadmap S-11).

- **Message:** a two-way admin conversation, one per user, shown in the user's `/messages` inbox.
- **Warn:** a warning message in that conversation. The user sees it as a banner on their next page load or route change and must acknowledge it.
- **Ban:** has a custom end date or is permanent, and needs a reason.
  - It stops the user on their next request and when they refresh their session.
  - It hides the user's sightings while it is active.
  - After the correct password, login tells the user that they are banned, until when, and why.
- **Picking a user:** the admin finds the user either through a "Moderate" action next to a sighting's reporter or a comment's author, or through an admin user search.

## Current State Analysis

Research: `context/changes/admin-moderate-users/research.md`.

- **The Admin role exists (S-10).**
  - It is a real Identity role store. A startup bootstrap grants the role from `Moderation:AdminEmails` and never revokes it.
  - Controllers read `User.IsInRole(RoleNames.Admin)` and pass `isAdmin` to services.
  - Services return `NotAdmin`, which the controllers map to `ForbiddenForNonAdmin()`: a bare 403 with a Warning log (`PigeonWatch/Api/WebApi/Controllers/FailureLoggingControllerBase.cs:67-72`).
- **Nothing checks the user per request.** The pipeline is `UseAuthentication` → log-scope middleware → `UseRateLimiter` → `UseAuthorization` (`PigeonWatch/Api/WebApi.Host/Program.cs:160-174`).
  - Bearer tokens are opaque Identity tokens, valid for 1 h, and cannot be revoked (`IntegrationTests/TokenLifecycleContractTests.cs:88-100`).
  - Rotating the security stamp makes the next refresh fail with 401 (`TokenLifecycleContractTests.cs:59-73`).
- **The `auth` route group already has an endpoint filter that wraps login and refresh** (`PigeonWatch/Api/DependencyInjection/PigeonWatchEndpointRouteBuilderExtensions.cs:24-78`).
  - It logs the outcome after `next`.
  - Identity's bearer sign-in writes the token response during `PasswordSignInAsync`, so a ban check at login has to run before `next`. This is framework behaviour that Phase 1 proves with a test first.
- **Lockout is the 5-attempt, 5-minute throttle** (`AccountServiceCollectionExtensions.cs:21-23`). The SPA shows `LockedOut` as "Too many failed attempts", and the test helper `ExpireLockout` writes `LOCKOUT_END` directly. A ban therefore must not use lockout.
- **Removed sightings.**
  - They are filtered by `REMOVED_AT IS NULL` in the two list queries (`PigeonWatch/Api/Data/Repositories/SightingRepository.cs:56,105`).
  - Single-sighting reads go through `SightingAccess(ReporterId, RemovedAt)` (`Api/BusinessObjects/SightingAccess.cs:3`) and `SightingVisibilityProvider.CanView`.
  - On the write side, `IsRemoved` makes every edit, comment, start and reply answer `SightingRemoved`.
- **Message threads (S-08) all belong to a sighting.**
  - `SIGHTING_ID` is non-null and part of the unique index `(SIGHTING_ID, PARTICIPANT_ID)`. The owner is always `Sighting.ReporterId` (`Api/Data/PigeonWatchDbContext.cs:72-101`).
  - The SPA thread URL is `/messages/:sightingId/:threadId` (`Frontend/src/app/features/messages/messages-page/messages-url-matcher.ts:3-14`).
- **No response carries another user's id.** The privacy sweep has no admin caller. The test plan says to add one "once admin-only responses name other users" (`context/foundation/test-plan.md:217`).
- **No notice concept exists.** `GET configuration/general` (the current user) is loaded at login and at session restore (`Frontend/src/app/core/auth/session.service.ts:91-97,213-216`).

## Desired End State

- **The admin (any account with the `Admin` role) can:**
  - search users by display name at `/admin/users`, or open a user from a "Moderate" link next to a sighting's reporter or a comment's author;
  - on `/admin/users/:id`, see the user's ban state, ban history and warning counts, read and write the admin conversation, send a message or a warning, ban the user (a chosen end date or permanent, plus a reason) and lift an active ban;
  - see every admin conversation, with unread replies counted in the existing header badge.
- **A member:**
  - sees a pinned "PigeonWatch admin" conversation at the top of `/messages` once the admin has written, and can reply to it;
  - sees an unacknowledged warning as a banner on every page after their next page load or route change, until they press "I understand".
- **A banned member:**
  - gets a 401 on their next API call. The refresh then fails because their security stamp was rotated, and the SPA ends the session at `/login`.
  - after entering the correct password at login, sees "Your account is banned until {date}" (or "permanently") and the reason. A wrong password still gets the generic error.
  - has their sightings hidden from everyone except admins (as for an S-10 removal) while the ban is active. They come back on their own when the ban ends or is lifted.
- **Admin accounts cannot be warned or banned. The admin cannot message, warn or ban themself.**

Verification: every success criterion below passes, and the E2E spec `tests/e2e/admin-moderate-users.spec.ts` is green.

### Key Discoveries:

- The service-check authorization pattern (`NotAdmin` checked first, then not-found, then the write) is documented in `PigeonWatch/Api/CLAUDE.md`, "Admin role and sighting removal". Reuse it; do not add policy attributes.
- An MVC global filter covers every controller action, but not the minimal-API Identity routes. A rotated security stamp covers refresh, and the login filter covers login (`PigeonWatchEndpointRouteBuilderExtensions.cs:24`).
- Code outside `DependencyInjection` cannot register services, and `WebApi.Host` calls only `AddPigeonWatch` and `MapPigeonWatch`. So the per-request check is an MVC filter registered in `AddWebApi`, not middleware in `Program.cs` (`PigeonWatch/Api/CLAUDE.md`, Architecture).
- The SPA interceptor refreshes once on a 401 and expires the session when the refresh returns 400 or 401 (`Frontend/src/app/core/auth/auth.interceptor.ts:22-49`). A 401 from the ban check plus a rotated stamp therefore lands on `/login` with no SPA change.
- `isExpectedClientStatus` does not include 403 (`Frontend/src/app/shared/http/problem-details.ts:31-35`). The ban therefore uses 401, not 403.
- Dates in the store are UTC `DateTime` (`REMOVED_AT` is `datetime2`). Keep ban dates the same type, so that the comparisons translate on both SQL Server and SQLite.

## What We're NOT Doing

- No admin role grant, revoke or demotion UI. Revoking stays configuration plus SQL.
- No admin removal or hiding of individual comments or messages, and no hiding of a banned user's comments or messages. Only their sightings are hidden.
- No blocking of new registrations by a banned person (by email, IP or device).
- No automatic escalation from warnings to a ban, and no warning expiry.
- No email or push notifications and no live delivery. Badges follow the existing fetch triggers; the banner also refreshes the general config on route changes, throttled like the unread badge (decided during phase 5 implementation).
- No moderation audit log beyond the `USER_BAN` rows and the warning messages.
- No warning or ban of an admin account, and no moderation of oneself.
- No Polish labels. New keys go in the neutral `UiLabels.resx`; S-12 owns Polish.
- No change to S-08 sighting threads or their URL scheme.

## Implementation Approach

The API phases come first, each test-first: add the contract tests, see them fail, then make them pass. The SPA phases follow.

- **Ban state** lives in its own `USER_BAN` table.
  - A ban is active when `LIFTED_AT IS NULL AND (ENDS_AT IS NULL OR ENDS_AT > now)`, with `now` taken from the injected `TimeProvider`.
  - Every ban rotates the target's security stamp.
- **Three places enforce a ban:**
  - an MVC global authorization filter on every authenticated controller action;
  - a login pre-check inside the `auth` group filter;
  - the stamp rotation, which covers refresh.
- **Hiding sightings is computed in the existing visibility rule.** "Removed" becomes "removed, or the reporter has an active ban", so every S-10 path applies unchanged and expiry needs no background job.
- **Admin conversations** use their own `ADMIN_THREAD` and `ADMIN_MESSAGE` tables. S-08 threads are untouched.
- **Admin-only user ids** (`reporterId`, `authorId`) appear only on admin responses, and the privacy sweep gains an admin caller that proves it.

## Critical Implementation Details

- **Login ban check ordering.**
  - The check runs inside the `auth` group filter before `next`, and only on `auth/login`.
  - It finds the user by email and continues only when the user exists, is not locked out, has an active ban, and `CheckPasswordAsync` returns true. In that case it returns a 401 ProblemDetails with detail `Banned` and the extensions `bannedUntil` (an ISO UTC string, or null when permanent) and `reason`, without calling `next`. With a wrong password on a banned account it calls `AccessFailedAsync` and returns Identity's own 401 `LockedOut` or `Failed` itself, so the password is hashed once (changed during impl-review F1). Every other case calls `next` unchanged.
  - So a wrong password, an unknown email or a locked account gets exactly today's answer. Identity's `CanSignInAsync` hook is not used, because it runs before the password check and would reveal that an account exists.
- **The ban gate status.** The gate returns 401 (not 403) with a ProblemDetails body keyed `AccountBanned` and a Warning log. It runs after `[Authorize]` succeeds, and it skips `[AllowAnonymous]` actions and anonymous requests.
- **What the admin sees on a hidden sighting.** A sighting hidden by a ban answers `isSightingRemoved: true` on threads and `SightingRemoved` on writes, exactly like an S-10 removal. Its `removedAt` stays null. The admin sees the new `isReporterBanned: true` instead, and the SPA shows the hidden-by-ban notice only to the admin.
- **The ban end date.** The SPA picks a calendar date. It sends the end of that day in the admin's local time as an ISO UTC instant, or no `endsAt` for a permanent ban. The API requires `endsAt > now`.

## Phase 1: Ban model and enforcement (API)

### Overview

Add the `USER_BAN` table, the admin ban and unban endpoints, the per-request ban gate and the login ban response. Write the contract tests first.

### Changes Required:

#### 1. Failing contract tests first

**File**: `PigeonWatch/Api/IntegrationTests/UserBanContractTests.cs` (new), `UserBanLoginContractTests.cs` (new)

**Intent**: Pin the ban behaviour before implementing it, including the framework assumptions the research left unverified: the login response is written during sign-in, and refresh fails after a stamp rotation. Alice is an admin, Bob and Carol are members, and the tests use `ManualTimeProvider`.

**Contract**: The tests must show the following.
- Carol's `POST admin/users/{bobId}/ban` answers 403, and nothing is written (read back by SQL).
- After Alice bans Bob:
  - Bob's existing access token gets 401 on `GET configuration/general` and on `POST sightings/{id}/comments`, at once and with no clock advance.
  - Bob's refresh token gets 401.
  - Bob's login with the correct password gets 401 detail `Banned` with `bannedUntil` and `reason`. With a wrong password it gets the generic 401 with no `Banned` detail and no ban extensions.
  - An unregistered email gets the generic answer.
- Advancing the clock past `endsAt` lets Bob log in again. So does `POST admin/users/{bobId}/unban`.
- Banning again while a ban is active replaces it: the old row is lifted, and the new end date and reason apply.
- Banning another admin answers 400 `CannotModerateAdmin`. Banning oneself answers 400 `CannotModerateSelf`.
- An empty or whitespace reason answers 400 `BanReasonRequired`. A reason over the limit is a model-binding 400.
- `endsAt` at or before now answers 400 `BanEndInPast`.
- An unknown user id answers 404.
- Unbanning a user with no active ban answers 200 with an unchanged state.
- No response carries an email.

#### 2. Business objects and rules

**File**: `PigeonWatch/Api/BusinessObjects/` (`ModerationRules.cs`, `ModerationErrorCodes.cs`, `UserBan.cs`, `UserBanResult.cs`)

**Intent**: A const-only rules class, PascalCase error codes and a plain ban record, following the existing `SightingRules` and `SightingErrorCodes` pattern.

**Contract**:
- `ModerationRules.BanReasonMaxLength = 500`.
- `ModerationErrorCodes`: `NotAdmin` (an alias of `SightingErrorCodes.NotAdmin`), `UserNotFound`, `CannotModerateAdmin`, `CannotModerateSelf`, `BanReasonRequired`, `BanEndInPast`, `AccountBanned`.
- `UserBan(Guid Id, Guid UserId, DateTime? EndsAt, string Reason, DateTime CreatedAt, Guid BannedBy, DateTime? LiftedAt)`.

#### 3. Entity, mapping and migration

**File**: `PigeonWatch/Api/Data/Entities/UserBanEntity.cs`, `Data/PigeonWatchDbContext.cs`, `Data/Mappers/UserBanMapper.cs`, `Data/Migrations/<timestamp>_AddUserBan.cs`

**Intent**: Store each ban as an auditable row so that bans have a history. `BANNED_BY` and `LIFTED_BY` are their own columns, because the audit interceptor overwrites `UPDATE_USER`. This is the same reason `REMOVED_BY` exists.

**Contract**: Table `USER_BAN`:
- `USER_ID`, a FK to `USER_ACCOUNT.ID`, restrict delete.
- Nullable `ENDS_AT` (`datetime2`), where null means permanent.
- `REASON` (`nvarchar(500)`).
- `BANNED_BY`, a FK to `USER_ACCOUNT.ID`, restrict delete.
- Nullable `LIFTED_AT` and `LIFTED_BY` (a FK, restrict delete).
- An index on `(USER_ID, LIFTED_AT, ENDS_AT)`.
- `dotnet ef migrations has-pending-model-changes` reports none.

#### 4. Repository

**File**: `PigeonWatch/Api/Data/Repositories/UserBanRepository.cs` (+ interface), `Data/Repositories/AccountRepository.cs` (or a new `UserModerationRepository`)

**Intent**: Read the active ban, create a ban (lifting any active one in the same save), lift the active ban, check whether a user exists and holds the Admin role, and rotate a user's security stamp through `UserManager`.

**Contract**:
- `GetActiveBanAsync(Guid userId, DateTime now, CancellationToken)` returns `UserBan?`.
- `IsUserBannedAsync(Guid userId, DateTime now, CancellationToken)` returns `bool` and is a single indexed `EXISTS`.
- `BanAsync(Guid userId, DateTime? endsAt, string reason, Guid bannedBy, DateTime now, CancellationToken)` returns `UserBan`.
- `LiftActiveBanAsync(Guid userId, Guid liftedBy, DateTime now, CancellationToken)` returns `UserBan?`.
- User lookup returns exists or not, plus whether the user is an admin, read from `USER_ROLE`.
- `RotateSecurityStampAsync(Guid userId, CancellationToken)`. Changed during impl-review F2: `BanAsync` writes the new security and concurrency stamps on the tracked user row in its own single save, and this separate method was removed, because a failure after the ban was saved left the stamp unrotated (no explicit transaction, since `EnableRetryOnFailure` rejects user-started transactions).

#### 5. Moderation service

**File**: `PigeonWatch/Api/BusinessLogic/Services/UserModerationService.cs` (+ interface)

**Intent**: The admin's ban and unban actions, plus `IsBannedAsync` for the gate and `GetActiveBanAsync` for login. The order of checks follows S-10. A rejected request writes nothing.

**Contract**:
- `BanAsync(Guid adminId, bool isAdmin, Guid targetId, DateTime? endsAt, string reason)` checks, in order:
  1. `NotAdmin`
  2. trim, then `BanReasonRequired`
  3. `BanEndInPast` (against `TimeProvider`)
  4. `UserNotFound`
  5. `CannotModerateSelf`
  6. `CannotModerateAdmin`
  7. then writes the ban and rotates the stamp (one repository call and one save since impl-review F2)
- `UnbanAsync(Guid adminId, bool isAdmin, Guid targetId)` checks `NotAdmin`, then `UserNotFound`, then lifts the ban (idempotent).

#### 6. Admin users controller (ban endpoints)

**File**: `PigeonWatch/Api/WebApi/Controllers/AdminUsersController.cs`, `WebApi/Models/BanUserRequestModel.cs`, `WebApi/Models/UserBanStateModel.cs`, view model creator + interface

**Intent**: Expose ban and unban, with the error mapping in the S-10 style.

**Contract**:
- `[Authorize]`, route `admin/users`.
- `POST {userId:guid}/ban` takes `{ endsAt?: string (ISO), reason: string }` (`[Required(AllowEmptyStrings = true)]`, `[MaxLength(500)]`) and returns 200 `UserBanStateModel { isBanned, endsAt, reason, bannedAt }`.
- `POST {userId:guid}/unban` returns 200 with the same model.
- Error mapping:
  - `NotAdmin` → `ForbiddenForNonAdmin()`
  - `UserNotFound` → 404 at Information
  - other codes → 400 `ValidationProblemDetails`, logged at Warning for `CannotModerateAdmin` and `CannotModerateSelf`
- `Cache-Control: private, no-store`.

#### 7. Ban gate

**File**: `PigeonWatch/Api/WebApi/Filters/BanGateFilter.cs` (new, an `IAsyncAuthorizationFilter`), `DependencyInjection/WebApiServiceCollectionExtensions.cs`

**Intent**: Refuse every authenticated controller action of a user with an active ban, at once.

**Contract**:
- Registered as a global MVC filter in `AddWebApi`, ordered after the framework `AuthorizeFilter`.
- It skips endpoints with `IAllowAnonymous` and requests with no valid `NameIdentifier`.
- An active ban answers 401 ProblemDetails keyed `AccountBanned` and logs a Warning: "Request rejected because the user is banned on {Route}".
- The architecture tests must still pass. A `Filters/` folder in `WebApi` needs its convention entry, or the type goes under `WebApi/Controllers/`. Decide when implementing by following the existing `ArchitectureTests` folder rules.

#### 8. Login ban response

**File**: `PigeonWatch/Api/DependencyInjection/PigeonWatchEndpointRouteBuilderExtensions.cs`

**Intent**: Tell a banned user, and only after the correct password, that they are banned. The auth event log records the `Banned` outcome.

**Contract**: On `auth/login` only, before `next`, the filter reads the `LoginRequest` argument and does the following.
- **When** the user exists, is not locked out, has an active ban and `CheckPasswordAsync` is true, it returns 401 ProblemDetails with detail `Banned` and the extensions `bannedUntil` and `reason`.
- **When** the same user has a wrong password, it calls `AccessFailedAsync` and returns 401 `LockedOut` (if that attempt locked the account) or `Failed`, matching Identity's answer, without calling `next`, so the password is hashed once (changed during impl-review F1).
- **Otherwise** it calls `next` unchanged.
- The existing outcome logger maps detail `Banned` to the outcome `Banned` at Warning.

#### 9. Registries and logging tests

**File**: `PigeonWatch/Api/IntegrationTests/EndpointFixtureRegistry.cs`, `ControllerFailureLoggingTests.cs`, `AuthEventLoggingTests.cs`, `PigeonWatch/Api/UnitTests/UserModerationServiceTests.cs`, `UnitTests/BanGateFilterTests.cs`

**Intent**: Keep the endpoint guards green, and pin the log levels and the service's order of checks.

**Contract**:
- Both routes are in `EndpointFixtureRegistry`, with seeded and unknown-id requests.
- The 403 and gate 401 Warnings are asserted.
- `AuthEventLoggingTests` asserts `Outcome=Banned`.
- Unit tests cover every service branch in order.

### Success Criteria:

#### Automated Verification:

- New contract tests fail before the implementation and pass after it: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~UserBan"`
- Migration has no pending model changes: `dotnet ef migrations has-pending-model-changes --project PigeonWatch/Api/Data/PigeonWatch.Data.csproj --startup-project PigeonWatch/Api/WebApi.Host/PigeonWatch.WebApi.Host.csproj`
- Build with style rules passes: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`
- Architecture tests pass: `dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj`
- Unit tests pass: `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj`
- Full integration suite passes, including endpoint coverage, protection and privacy sweep: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`

#### Manual Verification:

- Against the local API with LocalDB, after `dotnet ef database update` applies `AddUserBan` (the API does not migrate at startup, and a missing `USER_BAN` table makes login answer 500), use `curl.exe` from PowerShell. Ban a member as the admin. Check that the member's current token gets 401 on `GET configuration/general`, and that their login with the correct password returns the `Banned` detail with the reason.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Banned users' sightings hidden (API)

### Overview

Extend the S-10 visibility rule so a sighting is treated as removed while its reporter has an active ban.

### Changes Required:

#### 1. Failing contract tests first

**File**: `PigeonWatch/Api/IntegrationTests/BannedReporterVisibilityContractTests.cs` (new)

**Intent**: Mirror the removal-visibility table in `Api/CLAUDE.md` for a sighting whose reporter is banned, including the return to normal after unban and after expiry.

**Contract**: Alice is the admin, Bob is a member with a sighting, and Carol is a member with a thread on Bob's sighting. After Alice bans Bob:
- Bob's sighting is absent from Carol's `GET sightings/nearby` and `POST sightings/list` (both items and `totalCount`).
- Carol gets 404 on the sighting's detail, photo and comments.
- Carol's thread is still listed with `isSightingRemoved: true`, and her reply answers 400 `SightingRemoved`.
- Alice sees the sighting in nearby, list and detail with `isReporterBanned: true` and `removedAt: null`.
- After unban, or after `ManualTimeProvider` passes `endsAt`, every row returns to the behaviour of a visible sighting.
- An S-10 removal of a banned reporter's sighting stays removed after unban.

#### 2. Visibility input and rule

**File**: `PigeonWatch/Api/BusinessObjects/SightingAccess.cs`, `BusinessLogic/Services/SightingVisibilityProvider.cs` (+ interface), `UnitTests/SightingVisibilityProviderTests.cs`

**Intent**: One place decides "hidden".

**Contract**:
- `SightingAccess(Guid ReporterId, DateTime? RemovedAt, bool ReporterBanned)`.
- `CanView` is `(RemovedAt is null && !ReporterBanned) || viewerId == ReporterId || viewerIsAdmin`.
- `IsRemoved` is `RemovedAt is not null || ReporterBanned`, which feeds the existing `SightingRemoved` write refusals and `isSightingRemoved`.

#### 3. Repository queries

**File**: `PigeonWatch/Api/Data/Repositories/SightingRepository.cs`, `SightingCommentRepository.cs`, `SightingThreadRepository.cs`, `Data/Mappers/SightingThreadMapper.cs`, `Data/Mappers/SightingMapper.cs`

**Intent**: Compute `ReporterBanned` with the same active-ban predicate as Phase 1.
- Every `SightingAccess` projection gets it.
- `ListInBoxAsync` and `ListPageInRadiusAsync` exclude reporters with an active ban when `includeRemoved` is false. The exclusion applies to both the item query and the count.
- `SightingThreadMapper.ToThread` sets `IsSightingRemoved` from removal or the reporter's ban.

**Contract**:
- Each method that builds `SightingAccess` or filters on `REMOVED_AT` gains a `DateTime now` parameter, which the services pass from `TimeProvider`.
- The active-ban predicate is written once, as a reusable expression or query helper in `Data`, and shared with `UserBanRepository`.

#### 4. Admin-visible flag

**File**: `PigeonWatch/Api/BusinessObjects/Sighting.cs`, `WebApi/Models/SightingModel.cs`, `WebApi/ViewModelCreators/SightingViewModelCreator.cs`

**Intent**: Let the admin see why a sighting is hidden, without telling anyone else about another user's ban.

**Contract**:
- `SightingModel.isReporterBanned` is a `bool`.
- It is `true` only when the caller is an admin and the reporter has an active ban, and `false` for everyone else.
- The flag appears on single-sighting, nearby, list and mine responses.

### Success Criteria:

#### Automated Verification:

- New visibility tests fail before and pass after: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~BannedReporterVisibility"`
- Removal visibility tests still pass: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~SightingRemoval"`
- Build passes: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`
- Unit and architecture tests pass: `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj` and `dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj`
- Full integration suite passes: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`

#### Manual Verification:

- On the local API, a banned member's sighting disappears from another member's nearby response and comes back after an unban, checked with `curl.exe`.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Admin conversations and warnings (API)

### Overview

Add one admin conversation per user, with warning messages the user must acknowledge.
- Admins write through the admin routes; the member reads and replies through `admin-thread`.
- The unread count adds both conversation kinds.
- `configuration/general` carries the oldest pending warning.

### Changes Required:

#### 1. Failing contract tests first

**File**: `PigeonWatch/Api/IntegrationTests/AdminThreadContractTests.cs` (new)

**Intent**: Pin the participant, warning and unread rules before building them.

**Contract**: The tests must show the following.
- Carol (non-admin) gets 403 on `POST admin/users/{bobId}/messages`.
- When Alice posts a message to Bob, the thread is created.
- Bob's `GET admin-thread`, `GET admin-thread/messages` and `POST admin-thread/messages` (reply) work.
- Carol's `GET admin-thread` answers 404 while she has no thread. Carol can never read Bob's thread, because no member route takes a thread or user id.
- A member cannot start a thread: a reply before any admin message answers 404.
- A warning (`isWarning: true`) makes Bob's `GET configuration/general` carry `pendingWarning` with the oldest unacknowledged warning.
- `POST admin-thread/messages/{id}/acknowledge` sets `acknowledgedAt`. After it, `pendingWarning` moves to the next warning or becomes null. A second acknowledge is idempotent.
- Acknowledging a non-warning answers 400 `NotAWarning`. Another user's message id answers 404.
- Any admin message to an admin, plain or warning, answers 400 `CannotModerateAdmin` (changed during phase 6 manual verification: a conversation belongs to the member it is about and is shared by all admins, so an admin-to-admin message landed in the recipient's member-side "PigeonWatch admin" thread). A message to oneself answers 400 `CannotModerateSelf`.
- `GET threads/unread-count` counts:
  - for Bob: admin messages newer than Bob's marker;
  - for Alice: Bob's replies newer than the admin marker, summed with sighting-thread unread.
- `PUT admin-thread/read` and `PUT admin/users/{id}/read` move the markers by the S-08 rules: never backwards, and capped at server now.
- A banned user gets 401 from the gate on every member route.
- No response carries `senderId`, `userId`, an email or audit fields.

#### 2. Rules, codes and business objects

**File**: `PigeonWatch/Api/BusinessObjects/` (`AdminMessageRules.cs`, `ModerationErrorCodes.cs`, `AdminThread.cs`, `AdminMessage.cs`, `PendingWarning.cs`)

**Intent**: Follow the `SightingMessageRules` pattern.

**Contract**:
- `AdminMessageRules`: `TextMaxLength = 1000`, `PageSize = 20`.
- New codes: `AdminThreadNotFound`, `MessageNotFound`, `NotAWarning`, `MessageTextRequired` (alias).

#### 3. Entities and migration

**File**: `PigeonWatch/Api/Data/Entities/AdminThreadEntity.cs`, `AdminMessageEntity.cs`, `Data/PigeonWatchDbContext.cs`, `Data/Mappers/AdminThreadMapper.cs`, `Data/Migrations/<timestamp>_AddAdminThreads.cs`

**Intent**: A separate store, so S-08's owner-from-sighting rule stays intact.

**Contract**:
- `ADMIN_THREAD`:
  - `USER_ID`, a FK to `USER_ACCOUNT.ID`, restrict delete, with a unique index.
  - `LAST_MESSAGE_AT`.
  - Nullable `USER_LAST_READ_AT` and `ADMIN_LAST_READ_AT`. The admin side is shared by all admins.
  - An index on `LAST_MESSAGE_AT`.
- `ADMIN_MESSAGE`:
  - `THREAD_ID`, a FK, restrict delete.
  - `SENDER_ID`, a FK, restrict delete.
  - `TEXT` (`nvarchar(1000)`).
  - `IS_WARNING`.
  - Nullable `ACKNOWLEDGED_AT`.
  - An index on `(THREAD_ID, CREATE_DATE)`.
- Messages are append-only.

#### 4. Repository and service

**File**: `PigeonWatch/Api/Data/Repositories/AdminThreadRepository.cs` (+ interface), `BusinessLogic/Services/AdminThreadService.cs` (+ interface), `UnitTests/AdminThreadServiceTests.cs`

**Intent**: Admin post (create the thread on first use, then append), member reply, paged messages, mark read, acknowledge, oldest pending warning, and unread counts for both sides.

**Contract**:
- Admin post checks, in order: `NotAdmin`, then text validation, then `UserNotFound`, then `CannotModerateSelf`, then `CannotModerateAdmin` (warnings only), then the write.
- Member routes are always scoped to the caller's own thread by `USER_ID == callerId`, so no id-probing is possible.
- A message is "from admin" when `SENDER_ID != thread.USER_ID`.

#### 5. Controllers and models

**File**: `PigeonWatch/Api/WebApi/Controllers/AdminThreadController.cs` (new, route `admin-thread`), `AdminUsersController.cs`, `ThreadsController.cs`, `ConfigurationController.cs`, `WebApi/Models/` (`AdminThreadModel`, `AdminMessageModel`, `AdminMessagePageModel`, `AdminMessageRequestModel`, `PendingWarningModel`), `GeneralConfigurationModel.cs`, view model creators

**Intent**: The member and admin surfaces plus the shared badge and banner channels.

**Contract**:
- Member routes:
  - `GET admin-thread` → `AdminThreadModel { id, lastMessageAt, hasUnread, unacknowledgedWarningCount }`, or 404.
  - `GET admin-thread/messages?page=` → `AdminMessagePageModel`.
  - `POST admin-thread/messages { text }` → 201 `AdminMessageModel`.
  - `PUT admin-thread/read { seenAt }` → 204.
  - `POST admin-thread/messages/{messageId:guid}/acknowledge` → 200 `AdminMessageModel`.
- Admin routes:
  - `GET admin/users/{userId:guid}/messages?page=`.
  - `POST admin/users/{userId:guid}/messages { text, isWarning }` → 201.
  - `PUT admin/users/{userId:guid}/read { seenAt }` → 204.
- `AdminMessageModel { id, text, createdAt, isFromAdmin, isWarning, acknowledgedAt }`. It never carries a sender id or name; the SPA labels admin messages "PigeonWatch admin".
- `GET threads/unread-count` adds the admin-thread unread for the caller.
- `GeneralConfigurationModel.pendingWarning: PendingWarningModel { id, text, createdAt } | null`.
- Every GET sends `Cache-Control: private, no-store`.
- Status mapping:
  - `AdminThreadNotFound` and `MessageNotFound` → 404 at Information (since impl-review F7, `GET admin-thread`'s 404 logs at Debug).
  - `SenderNotFound` (the admin's own user row is gone) → 401 through `UnauthorizedForMissingUser`, as in S-08 (recorded during impl-review F8).
  - `NotAWarning`, `CannotModerateAdmin` and `CannotModerateSelf` → 400 at Warning.
  - Text codes → 400, not logged.

#### 6. Registries

**File**: `PigeonWatch/Api/IntegrationTests/EndpointFixtureRegistry.cs`, `FixtureContext.cs`, `PrivacySweep.cs`

**Intent**: Every new route has a fixture, and the sweep world seeds an admin message and a warning to Bob, so the member routes are swept.

**Contract**: The coverage, protection and privacy sweep tests stay green.

### Success Criteria:

#### Automated Verification:

- New tests fail before and pass after: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~AdminThread"`
- Migration has no pending model changes: `dotnet ef migrations has-pending-model-changes --project PigeonWatch/Api/Data/PigeonWatch.Data.csproj --startup-project PigeonWatch/Api/WebApi.Host/PigeonWatch.WebApi.Host.csproj`
- Build passes: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`
- Unit and architecture tests pass: `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj` and `dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj`
- Full integration suite passes: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`

#### Manual Verification:

- On the local API with `curl.exe`:
  - the admin sends a warning;
  - the member's `GET configuration/general` shows `pendingWarning`;
  - acknowledging clears it;
  - the member's unread count rose by one before the read.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Admin user lookup and admin-only ids (API)

### Overview

Add the admin user search, the user detail and the admin conversation list. Add admin-only user ids on sighting and comment responses, and add an admin caller to the privacy sweep.

### Changes Required:

#### 1. Failing contract tests first

**File**: `PigeonWatch/Api/IntegrationTests/AdminUserLookupContractTests.cs` (new), `PrivacySweepTests.cs`

**Intent**: Pin search, detail, the conversation list and the rule that ids appear only for the admin.

**Contract**: The tests must show the following.
- Search:
  - A non-admin gets 403 on all three routes.
  - `GET admin/users?query=bo&page=1` finds Bob by display name, case-insensitively, ordered by display name, with `totalCount`.
  - An empty query lists every user.
  - `InvalidPage` answers 400.
- Detail:
  - `GET admin/users/{id}` returns display name, joined date, `isAdmin`, the active ban, the ban history newest first (with lifted bans) and the warning counts.
  - An unknown id answers 404.
- `GET admin/threads?page=` lists conversations by last message, newest first, with `hasUnread` for the admin side.
- Ids:
  - Alice (admin) sees `reporterId` on sighting responses and `authorId` on comment responses.
  - Bob and Carol always get null for both.
  - A deleted comment's `authorId` is null for everyone.
- No admin response carries an email.

#### 2. Repository and service

**File**: `PigeonWatch/Api/Data/Repositories/UserModerationRepository.cs` (or the Phase 1 repository), `AdminThreadRepository.cs`, `BusinessLogic/Services/UserModerationService.cs`

**Intent**: Paged display-name search on `NORMALIZED_DISPLAY_NAME`, the user detail with bans and warning counts, and the admin thread list.

**Contract**:
- `SearchUsersAsync(string? query, int page, DateTime now)` → items `{ id, displayName, isAdmin, isBanned, banEndsAt, warningCount }` + `totalCount`, with page size `ModerationRules.UserPageSize = 20`.
- `GetUserAsync(Guid id, DateTime now)` → detail or null.
- `ListAdminThreadsAsync(int page)`.
- All three check `NotAdmin` first.

#### 3. Endpoints and models

**File**: `PigeonWatch/Api/WebApi/Controllers/AdminUsersController.cs`, `AdminThreadsController.cs` (new, route `admin/threads`), `WebApi/Models/` (`AdminUserListItemModel`, `AdminUserPageModel`, `AdminUserModel`, `UserBanHistoryModel`, `AdminThreadListItemModel`, `AdminThreadPageModel`), view model creators

**Intent**: The read surface the moderation pages need.

**Contract**:
- `GET admin/users?query=&page=` → `AdminUserPageModel { items, totalCount }`.
- `GET admin/users/{userId:guid}` → `AdminUserModel { id, displayName, createdAt, isAdmin, activeBan: UserBanStateModel | null, bans: UserBanHistoryModel[], warningCount, unacknowledgedWarningCount }`.
- `GET admin/threads?page=` → `AdminThreadPageModel { items: [{ userId, displayName, lastMessageAt, hasUnread }], totalCount }`. It leaves out the caller's own conversation, and so does the admin part of `GET threads/unread-count`: only a member who had a conversation and was later promoted to admin has one, and it belongs to their member side (recorded during impl-review F8).
- All three send `private, no-store`.

#### 4. Admin-only ids on existing responses

**File**: `PigeonWatch/Api/WebApi/Models/SightingModel.cs`, `SightingCommentModel.cs`, `WebApi/ViewModelCreators/SightingViewModelCreator.cs`, `SightingCommentViewModelCreator.cs`, the calling controllers

**Intent**: Let the admin open the moderation page from context, and only the admin.

**Contract**:
- `SightingModel.reporterId: Guid?` and `SightingCommentModel.authorId: Guid?` are filled only when the caller's token has the Admin role.
- The creators receive `isAdmin` from the controller, as the services already do.

#### 5. Privacy sweep admin caller

**File**: `PigeonWatch/Api/IntegrationTests/PrivacySweep.cs`, `PrivacySweepTests.cs`, `ResponseLeakScanner.cs` (if needed)

**Intent**: Act on `test-plan.md` §7: once admin-only responses name other users, the sweep needs an admin caller.

**Contract**:
- The sweep runs every route as anonymous, Alice, Bob and an admin.
- It asserts that a user id of another user appears only in admin responses, and that no response carries an email other than the caller's own on `configuration/general`.

### Success Criteria:

#### Automated Verification:

- New lookup tests fail before and pass after: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~AdminUserLookup"`
- Privacy sweep with the admin caller passes: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj --filter "FullyQualifiedName~PrivacySweep"`
- Build passes: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`
- Unit and architecture tests pass: `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj` and `dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj`
- Full integration suite passes: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`

#### Manual Verification:

- On the local API with `curl.exe`, the admin's `GET sightings/{id}` carries `reporterId` and a member's does not.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 5: Member experience (SPA)

### Overview

The banned message on login, the warning banner with "I understand", and the pinned admin conversation in `/messages`.

### Changes Required:

#### 1. Labels

**File**: `PigeonWatch/Api/BusinessObjects/Resources/UiLabels.resx`

**Intent**: Every new text is a key; there are no literals in the SPA.

**Contract**:
- `auth.errors.bannedUntil` ("Your account is banned until {0}. Reason: {1}") and `auth.errors.bannedPermanently` ("Your account is banned permanently. Reason: {0}").
- `moderation.warning.*` (banner title, acknowledge button, open conversation, error).
- `messages.admin.*` (row title "PigeonWatch admin", thread title, warning label, acknowledged marker, reply errors).

#### 2. Banned login message

**File**: `PigeonWatch/Frontend/src/app/shared/auth/auth-errors.ts`, `features/auth/login-page/login-page.ts`, `.html`, specs

**Intent**: Show the ban, its end date and the reason instead of the generic error.

**Contract**:
- `loginFailureResult` maps a 401 with detail `Banned` to a `banned` kind carrying `bannedUntil` (string | null) and `reason`, read with `problemExtension`.
- The login page formats the end date as a medium date in the browser locale.
- It is an expected status: not reported and shown without a reference.

#### 3. Warning banner

**File**: `PigeonWatch/Frontend/src/app/core/moderation/` (new: `moderation-api.ts`, `warning-banner/warning-banner.ts|html|scss`), `core/configuration/configuration.service.ts` (`GeneralConfiguration.pendingWarning`), `app.ts`, `app.html`, specs

**Intent**: Show the oldest pending warning on every page until it is acknowledged.

**Contract**:
- `app-warning-banner` renders above `<main>` when `generalConfig().pendingWarning` is set.
- It is a warning `app-alert` with the title, the text (plain interpolation, `pre-wrap`), the date, an "Open conversation" link to `/messages/admin` and an "I understand" `app-submit-button`.
- Acknowledging calls `POST admin-thread/messages/{id}/acknowledge`, then `ConfigurationService.loadGeneral()`, so the next pending warning, if any, replaces it.
- A failure shows an inline error and is reported under `moderation.warning.acknowledge`.
- `PendingWarningService` (`core/moderation/pending-warning.service.ts`) refreshes the general config on route changes while signed in, throttled to one leading and one trailing fetch per 5 s like `UnreadCountService`, never on sign-in (login already loaded it) and never while signed out. `ConfigurationService.refreshGeneral()` applies an answer only while the same user is still signed in, so a late answer never restores a cleared session. An unexpected failure is reported under `moderation.warning.refresh`.
- Initial-bundle code imports `shared/ui` by file path. Check `npm run build` against the budget and record the new size in `Frontend/CLAUDE.md`.
- The `initial` `maximumWarning` budget in `angular.json` goes from 550 kB to 570 kB (560 kB in phase 5, 570 kB after the phase 6 manual-verification changes; measured 566.62 kB). The moderation code that belongs in the initial chunk is what every signed-in page needs: `app-warning-banner`, `PendingWarningService`, `moderation-api.ts`, and the admin Moderation menu item with `adminGuard`. The admin pages, the ban dialog and the admin conversation stay lazy. The next feature that would cross 570 kB must trim the initial chunk or justify a raise in its own plan (accepted during impl-review F3).

#### 4. Admin conversation in /messages

**File**: `PigeonWatch/Frontend/src/app/features/messages/messages-page/` (`messages-url-matcher.ts`, `messages-page.ts|html`), `features/messages/admin-thread/` (new `app-admin-thread`), `core/moderation/moderation-api.ts`, specs

**Intent**: A pinned row at the top of the sidebar, and a conversation view for it, reusing the S-08 chat layout.

**Contract**:
- The matcher also accepts `/messages/admin`.
- The page loads `GET admin-thread` in its own stream. A 404 means no row, and other failures are reported under `messages.admin.load`.
- The pinned row shows "PigeonWatch admin", the last activity and an unread mark. It re-syncs whenever the unread count changes, like the inbox.
- `app-admin-thread` is a chat view:
  - oldest message on top, "Show older" paging, a reply box;
  - admin messages on the left, labelled "PigeonWatch admin";
  - warnings in a warning style, with "Acknowledged" or an "I understand" button that also reloads the general config;
  - after the first page it marks the thread read, then refreshes the unread count.

#### 5. Kitchen sink

**File**: `PigeonWatch/Frontend/src/app/dev/kitchen-sink/cell-definitions.ts`, `cell-stubs.ts`, `kitchen-sink.spec.ts`

**Intent**: Cover the new states.

**Contract**: Cells `header-warning-banner`, `messages-admin-row`, `messages-admin-thread`, `messages-admin-thread-warning` and `messages-admin-thread-error`, with stub modes and a marker assertion for each.

### Success Criteria:

#### Automated Verification:

- SPA tests pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)
- Production build passes within the bundle budget: `npm run build` (in `PigeonWatch/Frontend`)
- API build still passes after the resx change: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`

#### Manual Verification:

- In the dev server, as a warned member, the banner appears after a route change or a reload, and "I understand" removes it.
- The pinned admin row opens the conversation, and a reply is shown.
- A banned member's next action lands on `/login`, and logging in shows the end date and the reason.
- The kitchen-sink cells look right at 375, 768 and 1280 px.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 6: Admin moderation UI (SPA)

### Overview

The admin guard, the Moderation menu entry, the user search page, the user moderation page, the Moderate links and the hidden-by-ban states.

### Changes Required:

#### 1. Guard, route and menu

**File**: `PigeonWatch/Frontend/src/app/core/auth/auth.guards.ts`, `app.routes.ts`, `app.html`, specs

**Intent**: Admin-only routes, reached from the user menu.

**Contract**:
- `adminGuard` waits for the session to be ready. It allows `SessionService.isAdmin()` and otherwise redirects to `/`.
- Routes `admin/users` and `admin/users/:id` are lazy, guarded by `authGuard` and `adminGuard`, and use `layout: 'wide'`.
- The account menu gets a "Moderation" item (`header.moderation`) between Profile and Log out, for admins only.

#### 2. Admin API client and types

**File**: `PigeonWatch/Frontend/src/app/features/admin/admin-api.ts`, `admin.types.ts`, `admin-errors.ts`, specs

**Intent**: Typed calls for every Phase 1, 3 and 4 admin route, and an error mapper in the `sightingModerationFailure` style.

**Contract**:
- Kinds: `forbidden`, `notFound`, `cannotModerateAdmin`, `cannotModerateSelf`, `reasonRequired`, `endInPast`, `textRequired`, `unexpected`.
- `forbidden` and `unexpected` are reported. The others are shown with their own `admin.errors.*` messages.

#### 3. User search page

**File**: `PigeonWatch/Frontend/src/app/features/admin/admin-users-page/` (new)

**Intent**: Find a user and see the conversations that need attention.

**Contract**:
- A wide `app-page-card` titled `admin.users.title`.
- A "Conversations" section lists `GET admin/threads`, with unread marks first, each row linking to `/admin/users/:userId`.
- A display-name search field (debounced, through `GET admin/users`) shows rows with the name, an Admin badge, a Banned badge with the end date, and the warning count, plus a `mat-paginator` (with a `MatPaginatorIntl` like the list page's).
- Loading, empty and error states use `app-loading-indicator`, an info alert and `app-error-retry`.

#### 4. User moderation page

**File**: `PigeonWatch/Frontend/src/app/features/admin/admin-user-page/` (new), `admin-user-page/ban-dialog/` (new)

**Intent**: Everything the admin does to one user, in one place.

**Contract**:
- `GET admin/users/:id` drives the page:
  - the name and badges;
  - the active ban (until {date} or permanently, with the reason) with an Unban button;
  - the ban history list;
  - the warning counts.
- An admin conversation pane (`GET`/`POST admin/users/:id/messages`, mark read) has a composer with Send and "Send as warning".
- A Ban button opens `BanDialog`:
  - a Material datepicker (`matDatepicker` with a calendar toggle on the `--pw-color-surface` panel colour of the dropdowns, `DayMonthYearDateAdapter` that reads and writes the date as day/month/year, and `AdminDatepickerIntl` reading `common.datepicker.*` labels) whose minimum is tomorrow, a "Permanent" checkbox that disables the date, and a required reason textarea (max 500);
  - it opens at `--pw-ban-dialog-width` (`min(92vw, 36rem)`, panel class `ban-dialog-panel`), and its submit uses the new `danger` tone of `app-submit-button`, matching the red outlined Ban button on the page (changed during phase 6 manual verification, as was the checkbox focus layer, now off, with the strong focus ring kept for the keyboard);
  - the date field takes no typed or pasted text (`beforeinput` is cancelled and `inputmode="none"`; not `readonly`, because Signal Forms skips validation on a read-only field): a click, Enter or Space opens the calendar, and the Ban button and the calendar toggle have no focus state layer, so neither stays highlighted when focus returns after the popup or the calendar closes;
  - it sends the end of the chosen local day as an ISO UTC instant, or no `endsAt` for a permanent ban.
- For an admin target, Warn and Ban are hidden. For the admin's own id, the page shows only the state.
- From `xl` the page fills the viewport like `/messages`: the route has `fill: 'xl'` (new: `app-main--fill-xl`) and the card `fillHeight="xl"` (new `PageCardFill` value, host class `page-card-host--fill-xl`), the state column and the conversation stretch to the card height, the ban history fills the rest of its column and scrolls in its own box (a focusable region named by its heading), and the conversation's message list takes the full height. Below `xl` the card grows to fit its content and the page scrolls as a whole, like the users list: the state and the conversation keep their natural height, and only the ban history and the conversation's message list keep their own scroll, capped at `--pw-ban-history-max-height` (`min(16rem, 35dvh)`) and `--pw-admin-conversation-max-height` (`min(28rem, 55dvh)`) (changed during phase 6 manual verification).
- A Refresh header button (`messages.inbox.refresh`), like the messages page, reloads the user state without a loading state, reloads the conversation's first page and refreshes the unread count (added during phase 6 manual verification).
- Success reloads the page state and focuses the heading.
- Times app-wide use a 24-hour clock: the shared `dateTime` pipe (`shared/ui/date-time/date-time.pipe.ts`, format `MMM d, y, HH:mm:ss`) replaces every `date: 'medium'` in the templates, and the specs compare against its exported `dateTimeFormat`; date-only displays (`mediumDate`, the login lockout date) stay as they were (added during phase 6 manual verification).
- The active ban shows once, in an `app-alert` of the new `danger` kind (the danger colours of the Banned badge with role `status`, because it is a state and not a failure); the page no longer shows the Banned badge, which stays on the users list. The relative "… ago" labels round to the nearest minute, hour or day instead of down, so 1 h 42 min reads "2 h ago" (both changed during phase 6 manual verification).
- While a ban is active the header Ban button reads "Change ban" (`admin.user.changeBan`) and opens the same dialog, whose new ban replaces the active one; after an unban it reads "Ban" again (changed during phase 6 manual verification).
- For an admin, `/messages` also lists members' conversations with the admins, because the header badge already counts them: a pinned "Moderation" group (first page of `GET /admin/threads`, unread dots, "See all moderation conversations" to `/admin/users` when there are more) opens `AdminConversation` in the pane at `/messages/admin/:userId` with a link to the member's moderation page; opening it marks it read (`AdminConversation` gains a `markedRead` output) and Refresh reloads the group and the open conversation. Members see no change and make no admin requests (added during phase 6 manual verification).
- The `/messages` Refresh also calls the new `PendingWarningService.refresh()`, an immediate unthrottled re-read of `GET /configuration/general` (only while a session is active), so a new warning shows its banner without a route change (added during phase 6 manual verification).
- Unban is an outlined button in the success green (`button.admin-user__unban-button` overrides, mirroring the red Ban), and Send as warning is a tonal button in the warning banner colours (`matButton="tonal"` with `button.admin-conversation__warn` overrides: `--pw-color-warning-surface` container, `--pw-color-warning` label); neither keeps a focus state layer (changed during phase 6 manual verification).
- The conversation's Send and Send as warning share the compact height `--pw-control-height-compact` (2.5rem) instead of the 3rem `--pw-control-height` of filled buttons (changed during phase 6 manual verification).
- The users list pager matches the sighting list: `GET /admin/users` takes an optional `pageSize` of 10, 20 or 30 (default 10, `ModerationRules.UserPageSizeSmall/Medium/Large` and `UserDefaultPageSize` replace `UserPageSize`; any other size is 400 `InvalidPageSize`, an alias of the sighting code), and the page shows a "Users per page" select (`admin.users.perPage`), the `list.paginator.range` page number and the paginator whenever users are found; changing the size or the search reloads page 1, and an empty later page recovers to the last page (changed during phase 6 manual verification).
- Both page-size selects share the sighting pager's compact field override, show the focused outline and arrow colour only for keyboard focus (`:not(:has(:focus-visible))` form-field and select overrides), and both pagers zero the icon-button focus state layer. Every `.pw-select-panel` has a 1px `--pw-color-border` border instead of the primary-coloured sides, and attaches to its field on the side it opens from: below, it overlaps the field by `--pw-radius-md` with square top corners; above, the new `SelectPanelPlacement` directive (`shared/ui/select-panel/`, selector `mat-select[panelClass="pw-select-panel"]`, imported by every page with such a select) adds `pw-select-pane--above` to MatSelect's above positions, and `_common.scss` flips the overlap to the bottom with square bottom corners, so no stylesheet targets Material's own `mat-mdc-select-panel-above` class. Phase 7 documents the directive in `Frontend/CLAUDE.md` (changed during phase 6 manual verification).
- Every conversation view has the full-screen button: the button is now `app-chat-expand-button` (`features/messages/chat-expand-button/`, input `expanded`, output `pressed`, the same `button.message-thread__expand` and `messages.chat.maximize`/`messages.chat.close` labels), used by `app-message-thread`, the member's `app-admin-thread` and the admin's `app-admin-conversation`, which both gained `expanded` and `expandToggle`. `AdminThreadDialog` (`features/messages/admin-thread-dialog/`) and `AdminConversationDialog` (`features/admin/admin-user-page/admin-conversation-dialog/`, data `userId`, `displayName`, `canWarn`) reuse `fullScreenChatDialogConfig`, `closeDialogOnNavigation` and the dialog stylesheet from `message-thread-dialog`; the messages page opens them from the member admin thread and the moderation pane, the admin user page from its conversation, and each host reloads its inline view after close (the admin user page also re-fetches the user quietly, for a warning sent full screen). Expanded, the moderation conversation drops its list cap and titles itself `sighting.messages.thread.title` with the member's name; its title and hint ids are per instance (changed during phase 6 manual verification).
- The full-screen chat popup stops growing at `--pw-dialog-fullscreen-max-width` (70rem): `--pw-dialog-fullscreen-width` is now the smaller of the inset viewport width and that cap, so on a wide window the popup stays centred and the two sides of a conversation stay close enough to read; the height still fills the viewport (changed during phase 6 manual verification).
- Admin-to-admin messages are blocked (`AdminThreadService.PostAsAdminAsync` refuses any admin target with `CannotModerateAdmin`, with its unit and contract tests updated). For an admin target, the admin user page and the `/messages` moderation pane show the `admin.errors.cannotModerateAdmin` notice (now "Admin accounts can't be messaged, warned or banned.") instead of the conversation, and the page uses the single-column `admin-user--state-only` layout (changed during phase 6 manual verification).

#### 5. Moderate links and hidden-by-ban states

**File**: `PigeonWatch/Frontend/src/app/features/sightings/sighting-detail-page/sighting-detail-page.ts|html`, `sighting-comments/sighting-comments.ts|html`, `features/sightings/sighting.types.ts`, `shared/sighting-row/`, `nearby-map-page/`, specs

**Intent**: The admin acts from context and can see why a sighting is hidden.

**Contract**:
- `Sighting.reporterId: string | null`, `Sighting.isReporterBanned: boolean` and `SightingComment.authorId: string | null` are added.
- For the admin, a "Moderate" link (`sighting.detail.moderate`) goes next to the reporter, and a small "Moderate" link next to each non-deleted comment author, when the id is not the admin's own.
- On a sighting with `isReporterBanned`, the admin sees:
  - the `sighting.hiddenByBan.notice` info alert on the detail page;
  - a "Hidden" badge on list rows;
  - the muted removed marker, labelled `map.markerLabelHidden`.

#### 6. Kitchen sink

**File**: `PigeonWatch/Frontend/src/app/dev/kitchen-sink/cell-definitions.ts`, `cell-stubs.ts`, `kitchen-sink.spec.ts`

**Intent**: Cover the admin states.

**Contract**:
- New cells:
  - search page: `admin-users-loading`, `-list`, `-empty`, `-error`;
  - user page: `admin-user-active`, `-banned`, `-banned-permanent`, `-admin-target`;
  - dialog: `admin-ban-dialog`;
  - detail page: `detail-admin-moderate` and `detail-admin-hidden-by-ban`.
- Each has stub modes and a marker assertion.

### Success Criteria:

#### Automated Verification:

- SPA tests pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)
- Production build passes within the bundle budget: `npm run build` (in `PigeonWatch/Frontend`)
- API build still passes after the resx change: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`

#### Manual Verification:

- In the dev server as the admin:
  - Moderation is in the menu;
  - search finds a member;
  - Moderate on a sighting's reporter opens their page;
  - warn, ban (with a date and a reason) and unban all work, and the history shows each ban.
- A non-admin typing `/admin/users` lands on `/`.
- The new pages and the dialog work at 375 px and with the keyboard only.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 7: E2E and docs

### Overview

One Playwright spec for the whole moderation flow, plus documentation, so the next agent finds the mechanism without rediscovery.

### Changes Required:

#### 1. E2E spec

**File**: `PigeonWatch/Frontend/tests/e2e/admin-moderate-users.spec.ts` (new), `tests/e2e/helpers/` (extend `session.ts` only if a helper is missing)

**Intent**: Prove the flow in the real app with fresh contexts. It uses the shared helpers and the `E2E_ADMIN_*` credentials, and fails with a message when they are missing.

**Contract**:
1. A fresh member reports a sighting.
2. The admin opens it and follows "Moderate" to the member's page, then sends a warning.
3. The member reloads, sees the banner and presses "I understand"; the banner is gone, and the warning shows as acknowledged in the pinned admin conversation.
4. The member replies, and the admin sees the reply.
5. The admin bans the member (tomorrow, with a reason). The member's next navigation lands on `/login`, and logging in shows the reason.
6. A second fresh member's nearby response and map lack the sighting.
7. The admin unbans; the member logs in, and the sighting is back for the second member.

`logIn` stops at the first rejected login, so the banned login uses a direct form fill plus an assertion, not `logIn`.

#### 2. Documentation

**File**: `PigeonWatch/CLAUDE.md`, `PigeonWatch/Api/CLAUDE.md` (a new "User moderation" section plus the endpoint list and tables), `PigeonWatch/Frontend/CLAUDE.md` (a new "User moderation" section, the bundle size, the `danger` submit-button tone, the day/month/year date adapter and the 24-hour `dateTime` pipe as the one way to show a date and time, the `danger` alert kind, the rounded relative ages, the admin Moderation group on `/messages` with its `/messages/admin/:userId` route, and the `fill: 'xl'` route flag with `fillHeight="xl"`), `context/foundation/test-plan.md` §7 (the admin caller now in the sweep)

**Intent**: Record the ban mechanism, the gate and login order, hiding while banned, admin conversations, the admin-only ids, and their tests.

**Contract**: Each section names the routes, the order of checks, the status mapping and the test classes, in the existing style.

### Success Criteria:

#### Automated Verification:

- The E2E spec passes against the local API and SPA: `npx playwright test tests/e2e/admin-moderate-users.spec.ts` (in `PigeonWatch/Frontend`)
- The full E2E suite still passes: `npx playwright test` (in `PigeonWatch/Frontend`)
- The full API suites pass: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`, `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj` and `dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj`
- SPA tests pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)

#### Manual Verification:

- The documentation sections read correctly, and the endpoint list in `PigeonWatch/CLAUDE.md` matches the controllers.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- `UserModerationService` and `AdminThreadService`: every branch, in the documented order of checks.
- `SightingVisibilityProvider`: the `ReporterBanned` combinations.
- `BanGateFilter`: anonymous, allow-anonymous, banned and not banned.
- SPA: the error mappers, the guard, the banner, the admin thread, the admin pages, the ban dialog's date-to-instant conversion, and `loginFailureResult` for `Banned`.

### Integration Tests:

- `UserBanContractTests` and `UserBanLoginContractTests` (Phase 1).
- `BannedReporterVisibilityContractTests` (Phase 2).
- `AdminThreadContractTests` (Phase 3).
- `AdminUserLookupContractTests` and the privacy sweep with the admin caller (Phase 4).
- The endpoint coverage and protection guards for every new route.

### Manual Testing Steps:

1. As the admin, warn a member. As the member, reload, see the banner, and acknowledge it.
2. Ban the member with an end date and a reason. The member is signed out on their next action, and login shows the reason.
3. Confirm that the member's sighting is gone for another member, and back after an unban.
4. Try to ban an admin account: Warn and Ban are not offered, and a forged request answers 400.

## Performance Considerations

- The ban gate adds one indexed `EXISTS` on `USER_BAN (USER_ID, LIFTED_AT, ENDS_AT)` per authenticated controller request. This is within the per-request database reads the cooldown already accepts.
- The nearby and list queries gain a `NOT EXISTS` on the same index per reporter. The 200-row nearby cap and the paged list keep it bounded.
- No caching. A cache would delay a ban, which goes against the "immediately" decision.

## Migration Notes

- There are two additive migrations, `AddUserBan` and `AddAdminThreads`, applied by CI as before. No data backfill.
- Rollback: the new tables are unused once the code is reverted. Drop the migrations in reverse order only after a revert.
- An admin account must exist through `Moderation:AdminEmails`, as for S-10, before the E2E spec can run.

## References

- Research: `context/changes/admin-moderate-users/research.md`
- Admin role and the removal pattern: `context/archive/2026-11-17-admin-remove-sightings/plan.md`, `PigeonWatch/Api/CLAUDE.md` ("Admin role and sighting removal")
- Thread model to keep intact: `context/archive/2026-11-07-sighting-message-threads/plan.md`
- Auth filter: `PigeonWatch/Api/DependencyInjection/PigeonWatchEndpointRouteBuilderExtensions.cs:24-78`
- Removal filters: `PigeonWatch/Api/Data/Repositories/SightingRepository.cs:56,105`
- The privacy sweep re-evaluation note: `context/foundation/test-plan.md:217`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Ban model and enforcement (API)

#### Automated

- [x] 1.1 New contract tests fail before the implementation and pass after it — 097d5ad
- [x] 1.2 Migration has no pending model changes — 097d5ad
- [x] 1.3 Build with style rules passes — 097d5ad
- [x] 1.4 Architecture tests pass — 097d5ad
- [x] 1.5 Unit tests pass — 097d5ad
- [x] 1.6 Full integration suite passes, including endpoint coverage, protection and privacy sweep — 097d5ad

#### Manual

- [x] 1.7 Local ban: member token gets 401 and correct-password login returns the Banned detail with the reason — 097d5ad

### Phase 2: Banned users' sightings hidden (API)

#### Automated

- [x] 2.1 New visibility tests fail before and pass after — 9f9fe54
- [x] 2.2 Removal visibility tests still pass — 9f9fe54
- [x] 2.3 Build passes — 9f9fe54
- [x] 2.4 Unit and architecture tests pass — 9f9fe54
- [x] 2.5 Full integration suite passes — 9f9fe54

#### Manual

- [x] 2.6 Banned member's sighting leaves another member's nearby response and returns after unban — 9f9fe54

### Phase 3: Admin conversations and warnings (API)

#### Automated

- [x] 3.1 New tests fail before and pass after — 50eb7c0
- [x] 3.2 Migration has no pending model changes — 50eb7c0
- [x] 3.3 Build passes — 50eb7c0
- [x] 3.4 Unit and architecture tests pass — 50eb7c0
- [x] 3.5 Full integration suite passes — 50eb7c0

#### Manual

- [x] 3.6 Local warning shows as pendingWarning, acknowledging clears it, unread count rose before the read — 50eb7c0

### Phase 4: Admin user lookup and admin-only ids (API)

#### Automated

- [x] 4.1 New lookup tests fail before and pass after — 716f166
- [x] 4.2 Privacy sweep with the admin caller passes — 716f166
- [x] 4.3 Build passes — 716f166
- [x] 4.4 Unit and architecture tests pass — 716f166
- [x] 4.5 Full integration suite passes — 716f166

#### Manual

- [x] 4.6 Admin's sighting response carries reporterId and a member's does not — 716f166

### Phase 5: Member experience (SPA)

#### Automated

- [x] 5.1 SPA tests pass — 57aa9d9
- [x] 5.2 Production build passes within the bundle budget — 57aa9d9
- [x] 5.3 API build still passes after the resx change — 57aa9d9

#### Manual

- [x] 5.4 Warning banner appears after reload and I understand removes it — 57aa9d9
- [x] 5.5 Pinned admin row opens the conversation and a reply is shown — 57aa9d9
- [x] 5.6 Banned member lands on login and login shows end date and reason — 57aa9d9
- [x] 5.7 Kitchen-sink cells look right at 375, 768 and 1280 px — 57aa9d9

### Phase 6: Admin moderation UI (SPA)

#### Automated

- [x] 6.1 SPA tests pass — b5571a1
- [x] 6.2 Production build passes within the bundle budget — b5571a1
- [x] 6.3 API build still passes after the resx change — b5571a1

#### Manual

- [x] 6.4 Admin flow: menu, search, Moderate link, warn, ban with date and reason, unban, history — b5571a1
- [x] 6.5 Non-admin on /admin/users lands on / — b5571a1
- [x] 6.6 New pages and dialog work at 375 px and keyboard-only — b5571a1

### Phase 7: E2E and docs

#### Automated

- [x] 7.1 The E2E spec passes against the local API and SPA — 8fa7595
- [x] 7.2 The full E2E suite still passes — 8fa7595
- [x] 7.3 The full API suites pass — 8fa7595
- [x] 7.4 SPA tests pass — 8fa7595

#### Manual

- [x] 7.5 Documentation sections read correctly and the endpoint list matches the controllers — 8fa7595
