# Admin Moderates Users (S-11) — Plan Brief

> Full plan: `context/changes/admin-moderate-users/plan.md`
> Research: `context/changes/admin-moderate-users/research.md`

## What & Why

As the admin, a user can message, warn or ban another user (PRD FR-018, must-have). The PRD kept graduated moderation (message → warn → ban) on purpose. Comments and messages currently have no spam control beyond the cooldown, and S-07 and S-08 both deferred moderation to this slice.

## Starting Point

- S-10 gave us the Admin role (a token claim, granted by a startup bootstrap) and the service-check pattern (`NotAdmin` → 403).
- Nothing checks a user per request, and tokens can't be revoked for 1 h.
- Every message thread must belong to a sighting.
- No response carries another user's id, and there is no notice or banner concept.

## Desired End State

- **The admin** finds a user through a search page or a "Moderate" link next to a reporter or comment author. On the user's page the admin can message them, send a warning, ban them until a chosen date or permanently (with a reason), and lift a ban.
- **A warned member** sees a banner after their next page load until they press "I understand", and has a pinned "PigeonWatch admin" conversation in `/messages` that they can reply to.
- **A banned member** is signed out on their next request. After the correct password, login shows the end date and the reason. Their sightings are hidden while the ban lasts and come back on their own when it ends.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Ban timing | Immediate: a per-request gate plus a security-stamp rotation | The research found that a claim-based ban lasts up to 1 h. | Research + Plan |
| Ban duration | Custom end date or permanent; Unban exists | The admin wanted flexible sanctions without a fixed preset. | Plan |
| Ban input | End date (or Permanent) plus a required reason | The user learns why, and the history keeps the reason. | Plan |
| Banned user's sightings | Hidden while the ban is active, computed in the S-10 visibility rule | Timed bans expire with no background job, and S-10 removals never conflict. | Plan |
| Ban storage | Its own `USER_BAN` table, not Identity lockout | Lockout is the 5-minute throttle; its message and its test helper would conflict. | Research + Plan |
| Ban status code | 401 `AccountBanned`, then a failed refresh and `/login` | The SPA already ends the session on that path, and a 403 would be reported as unexpected. | Research |
| Login message | `Banned` with the end date and reason, only after the correct password | It keeps the "never confirm an email exists" rule. | Plan |
| Admin message | A two-way conversation, one per user, in `/messages` | Reuses the inbox and unread badge, and the user can reply or appeal. | Plan |
| Conversation storage | Separate `ADMIN_THREAD` and `ADMIN_MESSAGE` tables | S-08's owner-from-sighting rule and its tests stay untouched. | Plan |
| Warning | A flagged message plus a banner that must be acknowledged, carried in `configuration/general` | The warning is guaranteed to be seen, and the acknowledgement is recorded. | Plan |
| Targeting | In-context "Moderate" links plus an admin user search | Covers users seen in context and users with no visible content. | Plan |
| Admin-only ids | `reporterId` and `authorId` filled only for the admin; the privacy sweep gains an admin caller | Required by the test-plan §7 re-evaluation note. | Research + Plan |
| Admin edge cases | Admins can't be warned or banned; no self-moderation | The only admin can't lock themself out, and the bootstrap never fights a ban. | Plan |

## Scope

**In scope:**
- Ban and unban, with the per-request gate and the login message.
- Hiding banned reporters' sightings.
- Admin conversations, warnings and acknowledgement.
- Admin search, user detail and conversation list.
- Admin-only ids.
- The member and admin SPA screens, kitchen-sink cells, one E2E spec, and docs.

**Out of scope:**
- Role grant or demotion UI.
- Removing or hiding comments and messages.
- Blocking new registrations by a banned person.
- Automatic escalation from warnings to a ban.
- Notifications and live delivery.
- Moderating admins.
- Polish labels.
- Any change to S-08 threads.

## Architecture / Approach

A ban is a `USER_BAN` row. It is active while not lifted and either permanent or not yet ended, judged by `TimeProvider`. Three places enforce it:
- an MVC global authorization filter, which returns 401 `AccountBanned`;
- a login pre-check in the existing `auth` group filter, which runs before Identity signs in;
- the security-stamp rotation, which makes refresh fail.

`SightingAccess` gains `ReporterBanned`, so every S-10 removed-sighting path also covers a banned reporter. Admin conversations live in their own two tables, behind member routes (`admin-thread`) and admin routes (`admin/users/{id}/messages`). The unread count adds both conversation kinds. `configuration/general` carries the oldest pending warning, which the app-shell banner shows.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Ban model and enforcement (API) | `USER_BAN`, ban and unban endpoints, the ban gate and the login `Banned` response | Framework assumptions (the login writes tokens during sign-in, refresh checks the stamp) must hold; tests prove them first |
| 2. Sightings hidden (API) | Banned reporters' sightings hidden, with an admin-only flag | Every `SightingAccess` projection and both list queries need the ban predicate |
| 3. Admin conversations and warnings (API) | Two new tables, member and admin routes, the unread sum and `pendingWarning` | Keeping member routes free of ids so they can't be probed |
| 4. Admin lookup and ids (API) | Search, user detail, the conversation list and admin-only ids; the sweep gains an admin caller | Privacy sweep rework |
| 5. Member experience (SPA) | The banned login message, the warning banner and the pinned admin chat | Initial-bundle budget (the banner lives in the app shell) |
| 6. Admin moderation UI (SPA) | Guard, menu, search page, user page with the ban dialog, Moderate links, hidden states | Converting the date picker's local day to a UTC instant |
| 7. E2E and docs | The full-flow Playwright spec and the CLAUDE.md and test-plan updates | The E2E login retry must not lock the persistent admin account |

**Prerequisites:** S-08 and S-10 done (they are). The admin account must be registered and listed in `Moderation:AdminEmails` locally (user-secrets), with `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` set.
**Estimated effort:** about 6 to 8 sessions over 7 phases, with the API phases about half of it.

## Open Risks & Assumptions

- **Assumed:** the bearer sign-in writes the token response inside `PasswordSignInAsync`, and refresh validates only the security stamp. Phase 1's tests pin both before anything depends on them.
- The ban gate adds one indexed `EXISTS` per authenticated request. This is accepted, because a cache would delay a ban.
- A thread participant on a hidden sighting sees the existing "removed by an admin" notice. The wording stays as it is.
- A banned person can register a new account with another email. This is accepted for the MVP.

## Success Criteria (Summary)

- The admin can message, warn, ban (with a date or permanently, plus a reason) and unban a member from the in-context links or from search. Admins are protected from warnings and bans.
- A ban takes effect on the member's next request. Login explains it only after the correct password, and the member's sightings are hidden until the ban ends.
- A warning is shown to the member until acknowledged, and both sides can continue the conversation in their inbox.
