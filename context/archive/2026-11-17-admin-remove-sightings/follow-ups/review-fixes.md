# Review follow-ups: admin-remove-sightings

Queued from `reviews/impl-review.md` during triage on 2026-11-24.

## F5 — Kitchen-sink spec time grows with every cell

- **Where**: `PigeonWatch/Frontend/src/app/dev/kitchen-sink/kitchen-sink.spec.ts` (`beforeEach` renders the whole sink per test; `sinkTestTimeout` 15 s, `sinkRenderTimeout` 30 s).
- **Evidence**: with the .NET builds running in parallel, "shows the card of the selected marker" and "shows the no-match text when the chosen filter matches nothing" hit "Test timed out in 15000ms"; the spec alone passes 103/103 in about 409–521 s. Phase 4 already needed the separate 30 s cold-render budget. During the review-fix commit the pre-commit hook then timed out three different map tests across two runs, so `sinkTestTimeout` was raised from 15 s to 30 s as a stopgap (F5 Fix B).
- **Follow-up**: render only the cells a test needs (for example a TestBed host per cell or per view group, or splitting the spec by `group`), so a new cell stops slowing all 100+ tests. Measure how much of the per-test cost is the render versus jsdom setup first.
- **Done when**: the kitchen-sink spec's per-test time no longer grows with the number of cells, and the full frontend suite passes under the parallel .NET build load that triggered the timeouts.

## Phase 5 F3 — E2E helpers copied into a third spec

Queued from `reviews/impl-review-phase-5.md` during triage on 2026-11-30.

- **Where**: `PigeonWatch/Frontend/tests/e2e/admin-remove-sighting.spec.ts:3-49, 87-100`, `sighting-edit.spec.ts:3-30, 56-67`, `sighting-messages.spec.ts` (where `apiResponse` is named `threadResponse`), `auth.setup.ts:12-21`.
- **Evidence**: `emptyStorageState`, `apiResponse`, `openFreshPage`, `register` and the report-a-sighting sequence are copied word for word in three specs, and `logIn` repeats the login retry loop from `auth.setup.ts`. A change to the register, login or report form needs the same edit in 3–4 files.
- **Follow-up**: move them into `tests/e2e/helpers/` (for example `session.ts` for the fresh page, register and log in, and `sightings.ts` for reporting a sighting and waiting for an API response), use them from every spec and `auth.setup.ts`, and fold in phase 5 F4 (stop the login retry on the invalid-credentials alert) if it is still open. Do it before S-11 adds a fourth spec.
- **Done when**: no spec defines its own register, log-in, fresh-page or report helper, and the full Playwright suite passes.
