# Switch UI Language (S-12) — Plan Brief

> Full plan: `context/changes/switch-ui-language/plan.md`
> Research: `context/changes/switch-ui-language/research.md`

## What & Why

FR-021 requires that a user can switch the UI between English and Polish, with the choice remembered in the browser (`localStorage`, `pigeonwatch.culture`) and English as the default. Every slice since S-01 added English keys only, so S-12 translates the whole backlog of 396 keys at once and adds the switch the S-01 seam was built for.

## Starting Point

The API already serves any culture that has a satellite resx and falls back to English; the SPA reads the stored culture, bundles per-culture snapshots and renders labels through signals. Missing: `UiLabels.pl.resx`, any switcher UI, a caller of `CultureStore.save()`, culture-aware dates (no `LOCALE_ID` anywhere) and a guard that Polish stays complete.

## Desired End State

A guest picks Polski from a flag dropdown at the bottom of the login or register page, or a logged-in user picks it from a language submenu in the account menu; the page reloads fully in Polish, including dates, the datepicker calendar and the map zoom titles, and stays Polish on later visits. A spec fails whenever an English key lacks a Polish value.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Switcher placement | Flag dropdown in the bottom actions row of `/login` and `/register`, plus a language item with a hover submenu in the account menu | A new user can register in Polish, and logged-in users switch without leaving the page they are on. | Plan |
| How a switch applies | Save via `CultureStore.save()`, then reload | Dates, the datepicker and all 191 `translate()` call sites switch correctly with no `ResourceService` rework. | Research + Plan |
| Dates | Follow the UI language via `LOCALE_ID` from the stored culture plus Polish locale data; login ban date uses the app culture | A Polish UI with English month names would look broken; `MAT_DATE_LOCALE` follows `LOCALE_ID` for free. | Plan |
| Polish date-time format | `d MMM y, HH:mm:ss` for `pl`, English format unchanged | The English pattern would read `gru 5, 2026` in Polish. | Plan |
| Translation policy | Spec enforces en/pl parity (keys, non-blank values, `{n}` placeholders) | Later slices must add Polish values with their keys, so no raw keys or English drift. | Plan |
| Plurals | Neutral Polish wording (`Komentarze: 5`), no plural support | Keeps `translate()` and the resx rules unchanged. | Plan |
| Flags | Inline SVG, UK flag for English | Emoji flags render as letters on Windows. | Plan |
| Leaflet zoom titles | New `map.zoom.in/out` keys | The project rule forbids literal UI text. | Research + Plan |
| `UiResourceTests` | `de` replaces `pl` as the unsupported example; `pl-PL` pinned to English; new Polish-served test | `pl` is now supported; `tryParents: false` stays documented. | Research |

## Scope

**In scope:**
- `UiLabels.pl.resx` with all 396 keys, API test updates, SPA parity spec, fix for the spec that mutates the shared `pl` loader
- `LOCALE_ID` and Polish locale data, per-culture date-time format, ban date in app culture, translated zoom titles
- `CultureSwitcher` (save + reload), `app-flag`, shared language menu, guest dropdown, account-menu submenu
- One Playwright spec for the full switch flow; CLAUDE.md rule updates

**Out of scope:**
- In-place switching without reload, plural support, SPA English-merge fallback
- `navigator.language` detection, server-side language preference, `pl-PL` API handling
- Datepicker input format, number formatting, eager Polish snapshot bundling, translating user content

## Architecture / Approach

The API resx files remain the single label source; dropping in `UiLabels.pl.resx` makes the API serve `pl` and the generator bundle a `pl` snapshot. At boot, `CultureStore.selected()` drives both the label load (as today) and a new `LOCALE_ID` factory, so every date pipe and the Material datepicker format in that culture. The switcher UI calls `CultureSwitcher.switchTo()`, which saves the culture and reloads; boot then applies it everywhere.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Polish labels and parity | Full Polish resx, API tests, parity spec, loader-mutation fix | Translation quality and volume (~1,770 words); satellite build not yet verified |
| 2. Culture-aware formatting | Polish dates, datepicker calendar, ban date, zoom titles | `LOCALE_ID` must read the stored culture, not the label signal |
| 3. Language switcher | Flag dropdown on auth pages, account-menu submenu, save + reload | Longer Polish labels wrapping at 375 px; nested menu accessibility |
| 4. E2E coverage | Playwright spec for guest and logged-in switching | Guest context must start with empty storage state |

**Prerequisites:** S-01 resource seam (done); a Polish speaker available to review the translation.
**Estimated effort:** ~4 sessions across 4 phases; Phase 1 is mostly translation content.

## Open Risks & Assumptions

- Assumes SDK defaults build a `pl` satellite from the new resx; Phase 1 verifies it with a build and the API test.
- A Polish user sees English for one frame on each reload while the lazy `pl` snapshot chunk loads; accepted, not addressed here.
- Switching reloads the page, so unsaved form input (e.g. a half-typed login) is lost.
- API and SPA must ship together; otherwise `GET /resources/pl` answers English (and may be cached for 5 minutes).

## Success Criteria (Summary)

- A guest or logged-in user can switch between English and Polish from the agreed places, and the choice persists across visits.
- In Polish, no English text remains in labels, dates, the datepicker or the map controls.
- The parity spec, API tests and the new E2E spec run green in the suite and block a key added without its Polish value.
