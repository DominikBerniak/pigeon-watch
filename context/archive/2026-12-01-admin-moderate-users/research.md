---
date: 2026-12-01T14:05:01+01:00
researcher: Dominik Berniak (with Claude Code)
git_commit: a3cb70bd476006b5e20bcde8c61d65f053d91164
branch: admin-moderate-users
repository: 10xDevs (PigeonWatch)
topic: "S-11 admin-moderate-users: what exists to build admin message, warn and ban (FR-018) on, and what each action needs"
tags: [research, codebase, admin, moderation, identity, auth, messaging, s-11]
status: complete
last_updated: 2026-12-01
last_updated_by: Dominik Berniak (with Claude Code)
---

# Research: S-11 admin-moderate-users

**Date**: 2026-12-01T14:05:01+01:00
**Researcher**: Dominik Berniak (with Claude Code)
**Git Commit**: a3cb70bd476006b5e20bcde8c61d65f053d91164
**Branch**: admin-moderate-users
**Repository**: 10xDevs (PigeonWatch)

## Research Question

Roadmap slice S-11 (`context/foundation/roadmap.md:223-234`): "as the admin, user can message, warn or ban another user" (PRD FR-018, must-have, `context/foundation/prd.md:108-109`). The change folder had no request or frame artifact, so the question is taken from the roadmap entry and its listed risk:

1. What does S-10 already provide (role, authorization pattern, tests) that S-11 reuses?
2. How can a ban take effect, given that the Admin role and the user id live in bearer-token claims?
3. How can admin messaging fit the S-08 sighting-bound thread model (FR-012 names the admin as the only exception)?
4. Is there any notice concept a warning could use?
5. How could the admin pick the user to moderate, given the privacy rule that no user id reaches the client?
6. Which tests and guards a new moderation surface must satisfy.

## Summary

- **The role and the authorization pattern are ready.** Controllers read `User.IsInRole(RoleNames.Admin)` and pass `isAdmin` to services. The services return `NotAdmin`, which the controllers map to a bare 403 with a Warning log. This is a service check, not a policy attribute (`PigeonWatch/Api/WebApi/Controllers/FailureLoggingControllerBase.cs:67-72`). S-10 documented this for S-11 to reuse (`PigeonWatch/Api/CLAUDE.md`, "Admin role and sighting removal").
- **Nothing can stop a user mid-session today.** In the inspected request pipeline, no step looks the user up in the database on each request.
  - The pipeline is `UseAuthentication` → log-scope middleware → `UseRateLimiter` → `UseAuthorization` (`PigeonWatch/Api/WebApi.Host/Program.cs:160-174`), with no token-validated hook and no claims transformation.
  - Bearer tokens are opaque Identity tokens, valid for 1 hour and not revocable (`IntegrationTests/TokenLifecycleContractTests.cs:88-100`).
  - So a ban that must act at once needs a new per-request check. Identity lockout combined with a security-stamp rotation would close login and refresh, but not an access token that has already been issued.
- **Admin messaging does not fit the current thread table.**
  - `SIGHTING_THREAD.SIGHTING_ID` is non-null (`Data/Migrations/20261107170814_AddSightingMessageThreads.cs:19`) and is part of a unique `(SIGHTING_ID, PARTICIPANT_ID)` index (`Data/PigeonWatchDbContext.cs:84`).
  - The owner is always derived from `Sighting.ReporterId`. Every repository predicate and the SPA's URL scheme `/messages/:sightingId/:threadId` depend on this.
  - Either a new thread kind or a separate conversation store is needed.
- **There is no notice or notification concept.** The only cross-page indicator is the unread-message badge. It is fetched on login, after navigation (throttled to 5 s) and on refresh, never on a timer.
- **The admin has no way to pick a user.** No endpoint takes a user id. No user list, search or profile page exists. The inspected sighting, comment, thread and message response models name other users by display name only. Choosing a targeting mechanism is a product and privacy decision.
- **The behaviour of a warning or a ban is still undecided.** It is the roadmap's open unknown, owned by the user (`roadmap.md:232`), and no archived change decided any part of it.

## Detailed Findings

### 1. What S-10 provides

- **Role store.**
  - `ROLE` and `USER_ROLE` tables (migration `20261117133932_AddRoles`), with `RoleNames.Admin` as a const (`Api/BusinessObjects/RoleNames.cs:3-6`).
  - Registered with `.AddRoles<ApplicationRole>().AddRoleStore<PigeonWatchRoleStore>()` (`Api/DependencyInjection/AccountServiceCollectionExtensions.cs:31-32`).
  - `PigeonWatchUserStore` implements `IUserRoleStore`. Its `RemoveFromRoleAsync` exists (`Api/Data/Identity/PigeonWatchUserStore.cs:312-319`), but nothing in the inspected code calls it.
- **Bootstrap.**
  - `AdminRoleBootstrapper` grants the role to the emails listed in `Moderation:AdminEmails` once per API start. It never revokes the role (`Api/Data/Identity/AdminRoleBootstrapper.cs:14-103`).
  - There is no grant or revoke UI. Revocation means removing the email from configuration first and then deleting the `USER_ROLE` row by SQL (`context/deployment/deploy-plan.md:137`).
- **Claim flow to the SPA.**
  - `GET configuration/general` copies the `ClaimTypes.Role` claims into `currentUser.roles` (`Api/WebApi/Controllers/ConfigurationController.cs:45`).
  - The SPA computes `isAdmin` from them (`Frontend/src/app/core/auth/session.service.ts:27,59`). Outside specs and the dev kitchen sink, its only consumer is the sighting detail page (`sighting-detail-page.ts:182-187`).
  - The SPA has no admin route, admin page or role guard; its guards are `authGuard`, `guestGuard` and `unknownRouteRedirect` (`Frontend/src/app/app.routes.ts`).
- **Check order on admin actions.** The check is `NotAdmin` first, then `SightingNotFound`, then the write (`Api/BusinessLogic/Services/SightingService.cs:160-178`). The admin actions have no rate-limit policy (`context/archive/2026-11-17-admin-remove-sightings/plan.md:48`).
- **Claim staleness.** A role grant or revocation reaches a session only at its next login or `auth/refresh`. This was accepted for S-10, and S-10 recorded that "A ban or demotion that must act at once needs a per-request check instead of the claim" (`PigeonWatch/Api/CLAUDE.md`, "Claims staleness"). The test `Role_granted_after_login_appears_after_token_refresh` pins the refresh path (`IntegrationTests/AdminRoleContractTests.cs:50-62`).
- **Hard-delete is blocked.** `SIGHTING.REMOVED_BY` and every other FK to `USER_ACCOUNT` that `Api/CLAUDE.md` lists (reporter, comment author, thread participant, message sender, user role) is restrict-delete. A ban implemented as an account deletion would therefore fail for any user who has content. No account-delete endpoint exists, and S-01 scoped out account self-service (`context/archive/2026-10-04-register-and-login/plan.md:70`).

### 2. Enforcing a ban: authentication today

- **Tokens.**
  - Identity bearer tokens from `AddIdentityApiEndpoints` (`AccountServiceCollectionExtensions.cs:13`), protected by Data Protection. They are not JWTs. Only `POST auth/login` and `POST auth/refresh` are exposed (`Api/DependencyInjection/PigeonWatchEndpointRouteBuilderExtensions.cs:17, 82-113`).
  - No `BearerTokenOptions` override was found in `DependencyInjection/` or `WebApi.Host/Program.cs`. The tests pin the 1-hour access expiry: after 61 minutes the token gets 401 (`TokenLifecycleContractTests.cs:88-100`).
  - **Not verified:** `WebApi.Host/appsettings*.json` could not be read in this session (blocked by the permission classifier). The 14-day refresh lifetime comes from the S-01 archive (`context/archive/2026-10-04-register-and-login/plan.md:31,71`), not from the code.
- **No per-request user check.**
  - The pipeline at `Program.cs:160-174` has no step that loads the user.
  - The nearest checks run only inside some actions and only catch a deleted user:
    - `ConfigurationController.GetGeneral` returns `UnauthorizedForMissingUser` (`ConfigurationController.cs:40-43`).
    - The services return `ReporterNotFound`, `AuthorNotFound` or `SenderNotFound`, which the controllers map to 401.
  - The privacy-testing archive records that a deleted user's token still gets 200 on three sighting reads (`context/archive/2026-10-18-testing-api-privacy-authorization-contract/research.md:106`).
- **Identity lockout is already wired.**
  - `USER_ACCOUNT` has `LOCKOUT_END`, `LOCKOUT_ENABLED` and `ACCESS_FAILED_COUNT` (`Api/Data/Entities/UserAccountEntity.cs:32-36`). The store implements `IUserLockoutStore` (`PigeonWatchUserStore.cs:255-296`).
  - Options: 5 failures, a 5-minute lockout, enabled for new users (`AccountServiceCollectionExtensions.cs:21-23`).
  - A login during lockout answers 401 ProblemDetails with the detail `LockedOut` (`IntegrationTests/LockoutAndRateLimitContractTests.cs:18-45`). The SPA shows `auth.errors.lockedOut`, "Too many failed attempts. Try again in a few minutes." (`Api/BusinessObjects/Resources/UiLabels.resx:147-149`), which is the wrong message for a ban.
  - The `ExpireLockout` test helper overwrites `LOCKOUT_END` directly (`IntegrationTests/PigeonWatchApiFactory.cs:172-180`), so a ban stored in that column would share the column with the throttle.
- **Refresh and the security stamp.**
  - A password change rotates the stamp. Afterwards the old refresh token gets 401, while the old access token keeps getting 200 until it expires (`TokenLifecycleContractTests.cs:59-85`).
  - **Inferred from framework knowledge, not pinned by a test here:** the `MapIdentityApi` refresh validates only the security stamp, not lockout. Setting `LockoutEnd` without rotating the stamp would therefore let a banned user keep refreshing for up to the 14-day refresh lifetime.
- **SPA reaction to 401 and 403.**
  - On a 401 the interceptor refreshes once and retries. A 400 or 401 from the refresh expires the session and goes to `/login` (`Frontend/src/app/core/auth/auth.interceptor.ts:22-49`).
  - The consequence for a ban check that answers 401:
    - If the ban also rotates the stamp, the retry ends the session cleanly.
    - If it does not, refresh succeeds and the retried request hits the 401 again. The `AUTH_RETRIED` flag stops a second retry, but the user sees a failed action instead of a ban message.
  - 403 is not in the SPA's expected-status set `{400, 401, 404, 429}` (`Frontend/src/app/shared/http/problem-details.ts:31-35`). So a 403 ban response would be reported to `POST client-errors` as unexpected, unless that set or the feature mappers change. The existing 403 mappers are `comment-errors.ts:34` and `sighting-errors.ts:112,211`.
- **The write surface a ban must cover.** These endpoints need `[Authorize]` and could carry the check (anchors in `Api/WebApi/Controllers/`):
  - `PUT account/profile` (`AccountController.cs:39-55`) and `PUT account/password` (`:57-74`).
  - `POST sightings` (`SightingsController.cs:48-75`) and `PUT sightings/{id}` (`:77-106`).
  - Comments: `POST`, `PUT {commentId}` and `DELETE {commentId}` (`SightingCommentsController.cs:44-80`).
  - Threads: `POST` start or append (`SightingThreadsController.cs:45-46`), `POST {threadId}/messages` (`:77-78`) and `PUT {threadId}/read` (`:93-94`).
  - The thumbnail read creates a blob on a miss (`SightingsController.cs:165-174`).
  - Three paths are outside it:
    - `POST account/register` is anonymous, so a ban per account does not stop a new registration with another email.
    - `auth/login` and `auth/refresh` are Identity endpoints outside MVC, so a ban there needs lockout, a stamp rotation or an endpoint filter.
    - `POST client-errors` is anonymous.
- **A pattern to copy.** The FR-019 cooldown is the existing per-user check that hits the database on each request. The controller passes the user id, the service queries the repository and returns an error code, and the controller maps that code (`Api/BusinessLogic/Services/SubmissionCooldownProvider.cs:5-19`; `SightingService.cs:42-48`; `SightingCommentService.cs:135-142`). The other per-user per-request mechanism is the `sightingEdits` rate-limit partition by `NameIdentifier` (`Program.cs:92-107`).

### 3. Admin messaging and the S-08 thread model

- **Model.**
  - `SightingThreadEntity` has a non-null `SightingId`, `ParticipantId` (the contacting non-owner), `LastMessageAt` and per-side read markers. There is no owner column, because the owner is always `Sighting.ReporterId` (`Api/Data/Entities/SightingThreadEntity.cs:5-19`; `Api/Data/Mappers/SightingThreadMapper.cs:24-25`).
  - The unique index is on `(SightingId, ParticipantId)`, and every FK is restrict-delete (`PigeonWatchDbContext.cs:72-101`).
- **Rules.**
  - Only a non-owner may start a thread (`OwnSightingContact`). The recipient is never addressed directly (`Api/BusinessLogic/Services/SightingThreadService.cs:11-41`).
  - Every read and write is scoped by `ParticipantId == userId || Sighting.ReporterId == userId` (`Api/Data/Repositories/SightingThreadRepository.cs:51,64,140,158,290`). Outsiders get 404.
  - An admin has no extra read access to threads. `isAdmin` reaches only `StartAsync` and `ListForSightingAsync`, and only for the visibility check.
- **What an admin can do today.** An admin can already start an ordinary thread on someone's live sighting, which shows up as a normal sighting thread. That reaches only users who own a visible sighting, and the admin's message carries no admin marking.
- **S-08 left the door open.** The thread was deliberately keyed per (sighting, contacter), which "leaves S-11 free to add a different thread kind later" (`context/archive/2026-11-07-sighting-message-threads/plan.md:44`). An `OWNER_ID` column was rejected partly because "S-11 (admin threads) may want a different shape" (`reviews/impl-review.md:69-86`). Messages are append-only, which keeps a moderation trail (`plan-brief.md:26`).
- **Change surface for a conversation without a sighting.**
  - Backend: either a nullable `SIGHTING_ID` plus an explicit recipient column and a kind discriminator, or a separate admin-conversation table. The inbox `GET threads` and `GET threads/unread-count` (`Api/WebApi/Controllers/ThreadsController.cs`) would need to merge the new source.
  - API model: `SightingThreadModel` would need a nullable `sightingId` and `sightingName` plus a kind flag.
  - SPA:
    - `messagesUrlMatcher` accepts only `/messages` and `/messages/:sightingId/:threadId` (`Frontend/src/app/features/messages/messages-page/messages-url-matcher.ts:3-14`).
    - `MessageThread` requires a `sightingId` input and always links to the sighting (`message-thread.ts:137-138,176-185`).
    - The inbox rows show a sighting name (`messages-page.html:425-440`).
    - All thread API helpers are built on `sightings/{id}/threads` (`features/sightings/sightings-api.ts:105-159`).

### 4. Notices for warnings

- No notice, notification or system-message concept exists in the backend or in the SPA (searched: backend controllers and models, SPA `core/` and `shared/ui`). There is no toast or snackbar.
- These patterns exist and could be reused:
  - The one-off login notice passed through router state (`Frontend/src/app/features/auth/login-page/login-page.ts:74,123-127`).
  - The shared `app-alert` component (info, success, error). Message threads use it to show a read-only notice for a removed sighting in place of the reply form (`message-thread.html:117-121`).
  - The header unread badge (`Frontend/src/app/core/messages/unread-count.service.ts:25,43-49`; `app.html:19`). It is the only cross-page indicator found in the app shell.
- `GET configuration/general` is the existing "current user" channel. It is loaded at login (`session.service.ts:91-97`) and at session restore on a page load (`:213-216`). It is not reloaded after a refresh the interceptor triggers (`refreshTokens`, `:145-160`). It is one candidate carrier for a pending warning or a ban state, but on its own it would reach a signed-in user only after their next login or reload.

### 5. Picking the user to moderate

- No endpoint takes a target user id. The SPA has no route for another user's profile, a user list or a user search (`Frontend/src/app/app.routes.ts`).
- Every place where another user appears in a response uses the display name only:
  - The sighting reporter: `ReporterDisplayName` (`Api/WebApi/Models/SightingModel.cs:21`).
  - The comment author: `AuthorDisplayName` (`SightingCommentModel.cs:9`).
  - The thread counterpart and the message sender: display names (`SightingThreadViewModelCreator.cs:8-23`).
  - The hard rule in `PigeonWatch/CLAUDE.md` says that responses never carry another user's id or email.
- The business objects already carry the ids (`Sighting.ReporterId`, `SightingComment.AuthorId`, the thread `OwnerId` and `ParticipantId`). So an admin-only field or action could find the target without new queries.
- `DisplayName` has a unique normalized index (`PigeonWatchDbContext.cs:37`), but its owner can change it (`PUT account/profile`).
- The test plan expects this decision to affect testing: "an admin caller in the sweep becomes worth its cost once admin-only responses name other users" (`context/foundation/test-plan.md:217`).

### 6. Tests and guards a new surface must meet

- **Endpoint guards.**
  - `EndpointCoverageTests` fails when a new route has no fixture in `EndpointFixtureRegistry` (`IntegrationTests/EndpointCoverageTests.cs:8-60`).
  - `EndpointProtectionTests` checks that every protected endpoint answers 401 to an anonymous caller (`EndpointProtectionTests.cs:74`).
  - The privacy sweep calls admin endpoints only as anonymous or a non-admin member (`PigeonWatch/Api/CLAUDE.md`, "Admin role", Tests).
- **Factory helpers in `IntegrationTests/PigeonWatchApiFactory.cs`.**
  - The `adminEmails` constructor parameter (`:24-28`).
  - `CreateUserAsync` (`:77-88`), `CreateAdminAsync` (`:90-104`) and `ReadRolesAsync` (`:106-122`).
  - `ExpireLockout` (`:172-180`) and `DeleteUserAccount` (`:162-170`).
  - `ManualTimeProvider`, so token-ageing tests can run.
- **Test-plan risk.** Risk #3 names S-11 as the slice that adds the user-moderation endpoints and lists two anti-patterns: "Authenticated means authorized" and mocking the current-user provider (`context/foundation/test-plan.md:46,63`).
- **E2E.**
  - Shared helpers already live in `Frontend/tests/e2e/helpers/{session,sightings}.ts`. Commit a3cb70b moved them out of the specs, which closes S-10 follow-up Phase 5 F3, written "before S-11 adds a fourth spec".
  - Admin credentials come from `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` (`Frontend/tests/e2e/admin-remove-sighting.spec.ts:13-41`).
  - S-10 review F4 warned that unbounded login retries could lock the persistent admin account.

## Code References

- `PigeonWatch/Api/WebApi.Host/Program.cs:160-174`: the auth pipeline, with no per-request user check.
- `PigeonWatch/Api/WebApi/Controllers/FailureLoggingControllerBase.cs:13-25,67-72`: the 401 and 403 helpers (bare status, Warning log).
- `PigeonWatch/Api/WebApi/Controllers/ConfigurationController.cs:30-48`: the current user and the roles taken from claims.
- `PigeonWatch/Api/DependencyInjection/AccountServiceCollectionExtensions.cs:13,21-23,31-37`: Identity bearer tokens, the lockout options, the role store and the bootstrap.
- `PigeonWatch/Api/Data/Entities/UserAccountEntity.cs:28-36`: the security stamp and the lockout columns. There is no ban or warning field.
- `PigeonWatch/Api/Data/Identity/PigeonWatchUserStore.cs:243-319`: the stamp, lockout and role store methods.
- `PigeonWatch/Api/Data/Identity/AdminRoleBootstrapper.cs:14-103`: grant-only bootstrap.
- `PigeonWatch/Api/BusinessLogic/Services/SightingService.cs:160-178`: the `NotAdmin` check order.
- `PigeonWatch/Api/BusinessLogic/Services/SightingVisibilityProvider.cs:7-10`: `CanView` (removed sightings stay visible to the reporter and the admin).
- `PigeonWatch/Api/Data/PigeonWatchDbContext.cs:72-101`: the thread and message mapping and the unique index.
- `PigeonWatch/Api/Data/Repositories/SightingThreadRepository.cs:51-316`: participant-or-owner scoping and the unread counts.
- `PigeonWatch/Frontend/src/app/core/auth/auth.interceptor.ts:22-49`: 401 → refresh → retry, and session expiry.
- `PigeonWatch/Frontend/src/app/shared/http/problem-details.ts:31-35`: the expected client statuses (no 403).
- `PigeonWatch/Frontend/src/app/features/messages/messages-page/messages-url-matcher.ts:3-14`: the thread URL requires a sighting id.
- `PigeonWatch/Frontend/src/app/core/messages/unread-count.service.ts`: the badge fetch triggers.
- `PigeonWatch/Api/IntegrationTests/TokenLifecycleContractTests.cs:42-100`: stamp rotation and token-expiry probes.
- `PigeonWatch/Api/IntegrationTests/LockoutAndRateLimitContractTests.cs:18-45`: the `LockedOut` login response.

## Architecture Insights

- Authorization is done in the service, not through policies. Controllers read the claims, services return error codes, and controllers map the codes to statuses and log them. A ban check fits that shape, but it would have to be added to every write service, or become one cross-cutting step between `UseAuthentication` and `UseAuthorization`. The cross-cutting step would be new to this codebase.
- The cooldown and the `sightingEdits` limiter show that the codebase accepts a database read per request on write paths.
- Identity already provides two levers:
  - Lockout blocks login, but its message and its test helper assume a short throttle.
  - Rotating the security stamp blocks refresh after the access token expires.
  - Neither ends an access token that has already been issued. Of the mechanisms inspected, only a per-request check would.
- Every user FK listed in `Api/CLAUDE.md` is restrict-delete, so moderation fits soft state (a flag, a timestamp, or rows in a new table) and not deletion.
- Privacy is enforced by the shape of the responses: display names and server-computed flags, never ids. Any admin targeting by id has to be weighed against that hard rule and against the privacy sweep.

## Historical Context (from prior changes)

- `context/archive/2026-11-17-admin-remove-sightings/plan.md:50`, `plan-brief.md:56`: "No S-11 warn or ban behaviour". Supported: the current code has no warn or ban behaviour.
- `context/archive/2026-11-17-admin-remove-sightings/plan.md:71`, `plan-brief.md:78`: role staleness was accepted, and the S-11 ban must not rely on the claim. Supported: there is still no per-request check (`Program.cs:160-174`).
- `context/archive/2026-11-17-admin-remove-sightings/plan-brief.md:37`, `plan.md:63`: a policy attribute was rejected because its 403 skips the controller log. Supported: the code still uses `ForbiddenForNonAdmin()` (`FailureLoggingControllerBase.cs:67-72`).
- `context/archive/2026-11-17-admin-remove-sightings/plan.md:42-46`: out of scope there were a removal reason or notification, admin removal of comments and messages, and an admin list page. None of them exists now. FR-018 does not name them either, so they are not automatically in S-11's scope.
- `context/archive/2026-11-17-admin-remove-sightings/reviews/impl-review.md:34-51` (F1): accepting the thread-list probe was rated "weaker once S-11 adds more moderation state". It was fixed then, and the fix still holds per the visibility table in `Api/CLAUDE.md`.
- `context/archive/2026-11-07-sighting-message-threads/plan.md:33,35`: there is no message cooldown, and spam control "waits for S-10/S-11 moderation". Supported: there is still no message cooldown (`Api/CLAUDE.md`, "Sighting message threads").
- `context/archive/2026-10-04-register-and-login/plan.md:31,71`, `external-research.md:46-47`: tokens are opaque, 1 h access and 14 d refresh, with no revocation and no server-side logout. Partially verified: the 1 h expiry is pinned by a test, the 14 d refresh was not checked against appsettings.
- `context/archive/2026-10-18-testing-api-privacy-authorization-contract/research.md:170,173`: authorization is done through claim-scoped queries and service error codes, and sessions end only through a stamp rotation at refresh. Supported by the inspected pipeline and the token tests.
- `context/foundation/prd.md:107-109`: graduated moderation (message → warn → ban) was kept on purpose, and removal without a reason or appeal is accepted for a single admin.

## Related Research

- `context/archive/2026-11-17-admin-remove-sightings/research.md`: introduction of the role and the token-claim staleness.
- `context/archive/2026-11-07-sighting-message-threads/research.md`: the thread model and the admin exception to FR-012.
- `context/archive/2026-10-18-testing-api-privacy-authorization-contract/research.md`: the authorization contract and the deleted-user token behaviour.
- `context/archive/2026-10-04-register-and-login/external-research.md`: Identity bearer-token mechanics.

## Open Questions

Product decisions (owner: user). These belong to `/10x-frame` or `/10x-plan` and block the plan, not this research:

1. **What a ban does.**
   - Is it permanent, or does it have an end date? Is it reversible (unban)?
   - Does it act immediately (a per-request check) or within the 1 h access-token lifetime (lockout plus stamp rotation)?
   - Can a banned user still read anything?
   - What happens to their sightings, comments and threads (kept, hidden, marked)?
   - What do they see at login (a dedicated message instead of the `LockedOut` throttle text)?
2. **What a warning does.**
   - Is it a message in an admin conversation, a separate notice the user must acknowledge, or both?
   - Where is it shown (the inbox, a banner after login through `configuration/general`)?
   - Does it carry state that escalates toward a ban?
3. **The shape of an admin message.**
   - Is it a two-way conversation the user can reply to, or a one-way notice?
   - Does it live in the existing `/messages` inbox as a new thread kind?
   - Does it count toward the unread badge?
4. **How the admin targets a user.**
   - From context: an action next to a reporter, comment author or thread counterpart, with an admin-only id.
   - From an admin user lookup: by display name or email.
   - The choice decides whether admin-only responses carry user ids, and so whether the privacy sweep needs an admin caller (`test-plan.md:217`).
5. **Edge cases.**
   - Can the admin ban another admin or themself? The bootstrap would grant the role again at the next start.
   - Is demotion in scope? The roadmap risk mentions it, but FR-018 does not.

Evidence gaps (non-blocking):

- `WebApi.Host/appsettings*.json` was not readable in this session. No bearer-lifetime override was found in code, but the configuration files themselves were not checked.
- That refresh skips the lockout check, and that `SetLockoutEndDateAsync` does not rotate the stamp, are ASP.NET Core Identity framework behaviour inferred from knowledge, not pinned by a test in this repo. A plan that relies on either should add a contract test first.
