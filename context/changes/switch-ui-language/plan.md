# Switch UI Language (S-12) Implementation Plan

## Overview

Add Polish as the second UI language (FR-021, roadmap S-12). A complete `UiLabels.pl.resx` is kept complete by an en/pl parity spec, dates and the datepicker follow the chosen culture, and the user switches language from a flag dropdown on the login and register pages or from a language submenu in the logged-in account menu. Switching saves the culture under `pigeonwatch.culture` and reloads the page; English stays the default when nothing is stored.

## Current State Analysis

S-01 built the resource seam so that S-12 would "only add `UiLabels.pl.resx` + a switcher". The research (`context/changes/switch-ui-language/research.md`) confirms the API side holds and maps what the SPA still lacks:

- **API**: `UiResourceService` serves any culture with a satellite resx, merges English per key, and answers English for unknown cultures and for `pl-PL` (no parent lookup, `UiResourceService.cs:29-48`). `UiResourceTests.cs:28` uses `pl` as an example of an unsupported culture and will fail once the satellite exists.
- **SPA labels**: `CultureStore.selected()` reads `pigeonwatch.culture` and accepts only generated cultures (`culture-store.ts:17-25`); `save()` exists with no production caller (`:27-33`). `ResourceService` fixes the requested culture at construction and latches `servedByApi` (`resource.service.ts:25-26,67`), so it cannot change culture at runtime. The generator bundles every `UiLabels*.resx` into per-culture snapshots and a `supportedCultures` list (`generate-resources.mjs:109-132`).
- **Formatting**: nobody provides `LOCALE_ID` or registers locale data. `DateTimePipe` uses the fixed format `'MMM d, y, HH:mm:ss'` (`date-time.pipe.ts:4,13`), two templates use `| date:'mediumDate'`, the login ban date uses the browser locale (`login-page.ts:137`), and Leaflet's zoom control keeps its English titles (`map-view.ts:154-160`).
- **Switcher**: no language UI exists. The logged-in header has an account `mat-menu` (`app.html:30-38`); the login and register pages each end with an `actions` row holding the "No account? / Create account" and "Have an account? / Log in" links.
- **Tests**: `fallback-reporting.spec.ts:45,70` deletes and overwrites the shared `snapshots['pl']` loader; `label-coverage.spec.ts` checks keys against English only; no spec checks that Polish covers every key. E2E specs use English locators and never set a culture.

## Desired End State

- A guest on `/login` or `/register` opens a flag dropdown next to the bottom link, picks Polski, and the page reloads fully in Polish (labels, `<html lang="pl">`). The choice survives later visits.
- A logged-in user hovers (or keyboard-opens) the language item in the account menu and picks a language from its submenu; the page reloads in that language.
- In Polish, dates render with Polish month names (`5 gru 2026, 14:03:00`, `5 gru 2026`), the ban dialog's calendar is Polish, the login ban message formats its date in the app culture, and the map zoom buttons have Polish titles.
- Every English key has a non-empty Polish value with the same `{n}` placeholders; a spec fails the build otherwise, so later slices add Polish values with their keys.
- `GET /resources/pl` answers `culture: "pl"` with Polish values; `pl-PL` and unknown cultures still answer English.

Verify with the API unit tests, the SPA test suite (parity, switcher, formatting specs), the new E2E spec and a manual pass of the Polish UI at 375 px and desktop widths.

### Key Discoveries:

- `MAT_DATE_LOCALE` defaults to `inject(LOCALE_ID)` (`node_modules/@angular/material/fesm2022/_date-formats-chunk.mjs:4-7`), so providing `LOCALE_ID` also localises the datepicker calendar.
- There are 191 `translate()` calls in 28 non-dev files; a runtime switch would need each audited. Save + reload makes that audit and any `ResourceService` latch rework unnecessary.
- The only remaining `Intl` call in production code is the login ban date (`login-page.ts:137`).
- `L.map`'s `zoomControl` option is a boolean; localised titles need `zoomControl: false` plus an explicit `L.control.zoom({ zoomInTitle, zoomOutTitle })`.
- The fixed `DateTimePipe` format with Polish month names would read `gru 5, 2026`, so the format must depend on the culture.
- `Frontend/CLAUDE.md` "UI text and resources" forbids literal UI text and plural syntax; the switcher's language names and the zoom titles therefore become resx keys.

## What We're NOT Doing

- No in-place (no-reload) language switch; switching always reloads, and unsaved form input on the current page is lost.
- No plural support in `translate()`; Polish count labels use neutral wording instead.
- No English fallback merge in the SPA snapshot; the parity spec makes it unnecessary.
- No `navigator.language` detection; English stays the default when nothing is stored.
- No change to `pl-PL` handling in the API, and no supported-culture list or request-localization middleware.
- No change to the datepicker's fixed `dd/MM/yyyy` input format or to number/coordinate formatting.
- No server-side storage of the language (it stays a browser preference, not a profile field).
- No eager bundling of the Polish snapshot (see Open Risks: brief English frame on reload).
- No translation of user content (display names, ban reasons, messages, comments).

## Implementation Approach

Follow the S-01 design: the API resx files stay the single source of labels, and both sides pick up a new culture by file drop. Phase 1 lands the content and the guard that keeps it complete. Phase 2 makes formatting read the stored culture once at boot through `LOCALE_ID`, which works because Phase 3's switch reloads the page. Phase 3 adds the switch itself, and Phase 4 proves the full browser flow.

Every phase that adds keys adds both the English and the Polish value, so the parity spec stays green after each phase.

## Critical Implementation Details

- **Timing & lifecycle**: `LOCALE_ID` is resolved once when the root injector first asks for it, so the factory must read `CultureStore.selected()`, not `ResourceService.culture()`, which starts as `en` and changes only after the snapshot or API answer arrives. `registerLocaleData` for `pl` must run before the first date pipe renders (in `app.config.ts` module scope or `main.ts`).
- **State sequencing**: the switch must call `CultureStore.save()` and reload only when the save succeeded. If storage throws, `CultureStore` already reports `storage.culture`, and reloading would silently return to the old language.

## Phase 1: Polish labels and parity

### Overview

Add the full Polish resx, make the API tests describe the new reality, guard en/pl parity in the SPA suite, and fix the spec that mutates the shared Polish loader.

### Changes Required:

#### 1. Polish resource file

**File**: `PigeonWatch/Api/BusinessObjects/Resources/UiLabels.pl.resx`

**Intent**: Translate all 396 keys of `UiLabels.resx` into Polish so the API serves `pl` and the generator bundles a `pl` snapshot. Count labels are worded so the number needs no grammatical agreement.

**Contract**: Same keys as `UiLabels.resx`, same `{n}` placeholders per value, no plural syntax. Count keys (`map.found`, `list.page.titleWithCount`, `sighting.comments.titleWithCount`, `sighting.age.minutes`, `sighting.age.hours`, `sighting.age.days`, the cooldown-seconds label, `admin.users.warnings`) use a "label: {0}" or equivalent neutral form, e.g. `Komentarze: {0}`. Brand and product names (`common.appName`) stay unchanged. Verify the BusinessObjects build emits a `pl` satellite assembly; if SDK defaults do not pick it up, add the minimal csproj item.

#### 2. API resource tests

**File**: `PigeonWatch/Api/UnitTests/UiResourceTests.cs`

**Intent**: Stop using `pl` as the unsupported example and pin that Polish is served while near-misses still fall back.

**Contract**: `Unsupported_cultures_resolve_to_english` replaces `[InlineData("pl")]` with a culture that has no resx (e.g. `de`) and adds `pl-PL` (documents `tryParents: false`). A new test asserts `pl` answers `culture == "pl"`, the same key count as English, and a known key with its Polish value (e.g. `header.logout`).

#### 3. SPA parity spec

**File**: `PigeonWatch/Frontend/src/app/core/resources/label-parity.spec.ts` (new)

**Intent**: Fail the suite when a non-English culture misses a key, has an empty value, or drops or invents a placeholder, so every later slice must add Polish values with its keys.

**Contract**: For every culture in `supportedCultures` other than `en`: key set equals the English key set; every value is non-blank; the set of `{n}` tokens equals the English value's set. Also asserts `supportedCultures` contains `pl`, so a resx the generator did not pick up fails loudly. Read snapshots the same way `label-coverage.spec.ts` reads the English one (awaiting the lazy loader or importing the generated JSON).

#### 4. Shared loader mutation

**File**: `PigeonWatch/Frontend/src/app/core/fallback-reporting.spec.ts`

**Intent**: Now that a real `pl` loader is generated, the spec must restore it instead of deleting it, so later specs in the same worker see the real loader.

**Contract**: Capture the original `snapshots['pl']` before overriding (`:70`) and restore it in `afterEach` (`:45`) instead of `delete`.

#### 5. Rule documentation

**File**: `PigeonWatch/Frontend/CLAUDE.md` ("UI text and resources"), `PigeonWatch/Api/CLAUDE.md` (resource section near `:238-244`)

**Intent**: Record the new rule for later slices.

**Contract**: Every new key gets an English and a Polish value in the same change (enforced by `label-parity.spec.ts`); count labels use neutral wording instead of plural forms; Polish is a supported culture.

### Success Criteria:

#### Automated Verification:

- API unit tests pass, including the new Polish test and the updated unsupported-culture cases: `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj`
- API builds with no style violations: `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`
- Integration tests still pass: `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`
- The generator emits `ui-labels.pl.json` and `supportedCultures` lists `en` and `pl`: `node scripts/generate-resources.mjs` (in `PigeonWatch/Frontend`)
- The parity spec fails when a Polish key or placeholder is removed locally, and passes with the full file
- SPA tests pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)

#### Manual Verification:

- A Polish speaker reviews the Polish values for meaning, tone and neutral count wording
- With `pigeonwatch.culture` set to `pl` in devtools, the app renders in Polish after a reload and `GET /resources/pl` answers `culture: "pl"`

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Culture-aware formatting

### Overview

Make dates, the datepicker calendar, the login ban date and the map zoom titles follow the stored culture.

### Changes Required:

#### 1. Locale provider and locale data

**File**: `PigeonWatch/Frontend/src/app/app.config.ts`

**Intent**: Provide `LOCALE_ID` from the stored culture and register Polish locale data, so Angular date pipes and `MAT_DATE_LOCALE` follow the language chosen before the reload.

**Contract**: `{ provide: LOCALE_ID, useFactory: () => inject(CultureStore).selected() }`; `registerLocaleData` for `@angular/common/locales/pl` runs before bootstrap renders. `en` uses Angular's built-in data.

#### 2. Date-time format per culture

**File**: `PigeonWatch/Frontend/src/app/shared/ui/date-time/date-time.pipe.ts`, `date-time.pipe.spec.ts`

**Intent**: Keep the English output unchanged and give Polish its natural day-month order.

**Contract**: The format depends on the injected locale: English keeps `'MMM d, y, HH:mm:ss'`; Polish uses `'d MMM y, HH:mm:ss'` (`5 gru 2026, 14:03:00`). The spec keeps its `en-US` case and adds a `pl` case.

#### 3. Login ban date

**File**: `PigeonWatch/Frontend/src/app/features/auth/login-page/login-page.ts` and its spec

**Intent**: Format the ban end date in the app culture instead of the browser locale.

**Contract**: `formatBanDate` uses the injected `LOCALE_ID` (Angular `formatDate` with `'mediumDate'`, or `Intl.DateTimeFormat(locale, …)`); an invalid date still returns the raw value. The spec covers a `pl` locale.

#### 4. Leaflet zoom titles

**File**: `PigeonWatch/Frontend/src/app/shared/map/map-view/map-view.ts` and its spec; `UiLabels.resx`, `UiLabels.pl.resx`

**Intent**: Replace Leaflet's hardcoded "Zoom in" / "Zoom out" with translated titles, as the no-literal-text rule requires.

**Contract**: Create the map with `zoomControl: false` and add `control.zoom({ zoomInTitle, zoomOutTitle })` from new keys `map.zoom.in` ("Zoom in" / "Powiększ") and `map.zoom.out` ("Zoom out" / "Pomniejsz"). Control position stays top-left.

#### 5. Documentation

**File**: `PigeonWatch/Frontend/CLAUDE.md`

**Intent**: Record that `LOCALE_ID` comes from the stored culture at boot and that a culture change therefore reloads the page.

**Contract**: One short paragraph in "UI text and resources".

### Success Criteria:

#### Automated Verification:

- Date pipe, login page and map view specs pass with the new `pl` cases: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)
- Production build succeeds with Polish locale data: `npm run build` (in `PigeonWatch/Frontend`)
- Parity spec still passes with the new `map.zoom.*` keys

#### Manual Verification:

- With `pl` stored, sighting detail, messages and admin user pages show Polish month names; English output is unchanged with `en`
- The ban dialog's datepicker shows Polish month and day names
- The map zoom buttons show Polish titles on hover

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Language switcher

### Overview

Add the save-and-reload switch, the flag visuals and the two entry points: a dropdown in the login/register actions row and a hover submenu in the account menu.

### Changes Required:

#### 1. Culture switch service

**File**: `PigeonWatch/Frontend/src/app/core/resources/culture-switcher.ts` (new) and spec; `culture-store.ts`

**Intent**: One place that changes the language: save the culture, then reload, with the reload injectable so specs never reload the test runner.

**Contract**: `CultureSwitcher.switchTo(culture: string): void`: no-op when `culture` equals `ResourceService.culture()`; ignores cultures not in `SUPPORTED_CULTURES`; calls `CultureStore.save()` and reloads only when the save succeeded. `CultureStore.save()` returns `boolean` (false after a reported storage failure). The reload is an injection token (e.g. `PAGE_RELOAD`, default factory reloading `document.location`). Spec covers: switch saves and reloads; same culture does nothing; failed save reports once and does not reload.

#### 2. Flag component

**File**: `PigeonWatch/Frontend/src/app/shared/ui/flag/` (new), exported from `shared/ui/index.ts`

**Intent**: Render the UK and Polish flags as inline SVG so they look the same on every OS (emoji flags show as letters on Windows).

**Contract**: `app-flag` with `culture` input (`'en' | 'pl'`), decorative (`aria-hidden="true"`), sized to sit beside menu text; no text content, so `label-coverage.spec.ts` stays green.

#### 3. Language menu

**File**: `PigeonWatch/Frontend/src/app/shared/ui/language-menu/` (new) and spec; `UiLabels.resx`, `UiLabels.pl.resx`

**Intent**: One reusable `mat-menu` listing the supported languages with flag and name, marking the current one, and calling `CultureSwitcher.switchTo` on selection; used by both entry points.

**Contract**: Component wraps a `<mat-menu>` and exposes it (e.g. `menu` via `viewChild(MatMenu)`) so a trigger can target it with `[matMenuTriggerFor]`. Items are `menuitemradio` (or equivalent) with `aria-checked` on the current culture. New keys: `language.label` ("Language" / "Język"), `language.names.en` ("English" in both files), `language.names.pl` ("Polski" in both files); language names are endonyms. Spec covers rendering both languages, the checked state, and that selecting the other language calls the switcher.

#### 4. Guest dropdown on login and register

**File**: `PigeonWatch/Frontend/src/app/features/auth/login-page/login-page.html`, `register-page/register-page.html`, their styles and specs

**Intent**: Let a guest change language on both auth pages, at the bottom, next to the "Create account" / "Log in" link.

**Contract**: A trigger button in the existing `actions` row showing the current flag and language name (accessible name from `language.label`), opening the shared language menu; on narrow screens the row wraps without overlapping the link. Page specs assert the trigger is present.

#### 5. Account menu submenu

**File**: `PigeonWatch/Frontend/src/app/app.html`, `app.ts`, `app.spec.ts`

**Intent**: Give logged-in users a language item in the account menu that opens the language list as a submenu on hover (and with keyboard).

**Contract**: A `mat-menu-item` with `[matMenuTriggerFor]` pointing at the shared language menu, labelled `language.label` with the current flag, placed before Log out. App spec asserts the item exists for a logged-in user and opens the language list.

**Addendum (impl-review F4, 2026-12-06)**: Implemented without the flag. The item reads `language.label` as plain text, because the other account-menu items carry no icons. The flags appear in the submenu items, and `app.spec.ts` pins the absence.

### Success Criteria:

#### Automated Verification:

- Switcher, flag, language menu, auth page and app specs pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)
- Parity and label-coverage specs pass with the new `language.*` keys
- Production build succeeds: `npm run build` (in `PigeonWatch/Frontend`)

#### Manual Verification:

- On `/login` and `/register`, the flag dropdown sits next to the bottom link, switching reloads the page in the chosen language, and the choice survives closing and reopening the browser
- In the account menu, hovering the language item opens the submenu, the Right arrow key opens it from the keyboard, and switching reloads in the chosen language
- Flags render correctly on Windows and at 375 px; Polish labels do not break the header, the auth actions row or the nearby-map toolbar at 375 px

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: E2E coverage

### Overview

Prove the browser flow end to end with one Playwright spec, driven through `/10x-e2e`.

### Changes Required:

#### 1. Language switch spec

**File**: `PigeonWatch/Frontend/tests/e2e/switch-language.spec.ts` (new), reusing `tests/e2e/helpers/session.ts`

**Intent**: Cover what unit specs cannot: the real reload, `localStorage` persistence and the culture applied on the next visit, through both entry points.

**Contract**: Starts as a guest (empty storage state) on `/login`; opens the language dropdown, picks Polski; after the reload the login submit button shows its Polish label, `html[lang]` is `pl` and `localStorage['pigeonwatch.culture']` is `pl`; a fresh navigation keeps Polish. Then logs in with a seeded user, opens the account menu, opens the language submenu, picks English; after the reload the header shows English and storage holds `en`. Polish expectations come from the Polish resx values, not invented strings. Other specs keep running in English because nothing stores a culture for them.

### Success Criteria:

#### Automated Verification:

- The new spec passes against the local API and SPA: `npx playwright test tests/e2e/switch-language.spec.ts` (in `PigeonWatch/Frontend`)
- The full E2E suite still passes in English: `npx playwright test` (in `PigeonWatch/Frontend`)
- SPA tests pass: `npm test -- --watch=false` (in `PigeonWatch/Frontend`)

#### Manual Verification:

- The trace of the new spec shows the reload after each switch and no console errors

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- API: `pl` served with Polish values and full key count; `de`, `pl-PL` and invalid tags fall back to English.
- SPA: en/pl parity (keys, non-blank values, placeholder sets); `CultureSwitcher` save/reload, same-culture no-op, storage-failure path; language menu checked state and selection; `DateTimePipe` and ban date in `pl`; map zoom titles from keys.

### Integration Tests:

- Existing API integration suite stays green; the resources endpoint behaviour is covered by `UiResourceTests`.
- E2E: guest switch on `/login` to Polish, persistence across navigation, logged-in switch back to English via the submenu.

### Manual Testing Steps:

1. Clear site storage, open `/login`: English. Pick Polski from the flag dropdown: page reloads in Polish.
2. Go to `/register`: still Polish; switch back and forth from its dropdown.
3. Log in, open the account menu, hover the language item, pick English: page reloads in English.
4. In Polish, open a sighting detail page, the messages page, and as admin the user page and ban dialog: Polish dates and calendar.
5. At 375 px in Polish, check the header, the auth actions row and the nearby-map toolbar for wrapping.

## Performance Considerations

Polish locale data adds a few kilobytes to the main bundle; the Polish label snapshot stays a lazy chunk.

## Migration Notes

No data migration. Users with nothing stored keep English. Ship the API and SPA in the same deploy: a SPA with a stored `pl` against an API without the satellite would receive English from `GET /resources/pl` until the API is updated.

## References

- Related research: `context/changes/switch-ui-language/research.md`
- Roadmap slice: `context/foundation/roadmap.md` (S-12), PRD FR-021 (`context/foundation/prd.md:112`)
- S-01 resource seam: `context/archive/2026-10-04-register-and-login/plan-brief.md`
- Culture store: `PigeonWatch/Frontend/src/app/core/resources/culture-store.ts:17-33`
- Resource service: `PigeonWatch/Frontend/src/app/core/resources/resource.service.ts:22-101`
- API resolution: `PigeonWatch/Api/BusinessLogic/Services/UiResourceService.cs:10-48`
- Account menu: `PigeonWatch/Frontend/src/app/app.html:30-38`
- Map creation: `PigeonWatch/Frontend/src/app/shared/map/map-view/map-view.ts:154-160`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Polish labels and parity

#### Automated

- [x] 1.1 API unit tests pass, including the new Polish test and the updated unsupported-culture cases — e45d7e4
- [x] 1.2 API builds with no style violations — e45d7e4
- [x] 1.3 Integration tests still pass — e45d7e4
- [x] 1.4 The generator emits `ui-labels.pl.json` and `supportedCultures` lists `en` and `pl` — e45d7e4
- [x] 1.5 The parity spec fails when a Polish key or placeholder is removed locally, and passes with the full file — e45d7e4
- [x] 1.6 SPA tests pass — e45d7e4

#### Manual

- [x] 1.7 A Polish speaker reviews the Polish values for meaning, tone and neutral count wording — e45d7e4
- [x] 1.8 With `pigeonwatch.culture` set to `pl` in devtools, the app renders in Polish after a reload and `GET /resources/pl` answers `culture: "pl"` — e45d7e4

### Phase 2: Culture-aware formatting

#### Automated

- [x] 2.1 Date pipe, login page and map view specs pass with the new `pl` cases — 0c93f68
- [x] 2.2 Production build succeeds with Polish locale data — 0c93f68
- [x] 2.3 Parity spec still passes with the new `map.zoom.*` keys — 0c93f68

#### Manual

- [x] 2.4 With `pl` stored, sighting detail, messages and admin user pages show Polish month names; English output is unchanged with `en` — 0c93f68
- [x] 2.5 The ban dialog's datepicker shows Polish month and day names — 0c93f68
- [x] 2.6 The map zoom buttons show Polish titles on hover — 0c93f68

### Phase 3: Language switcher

#### Automated

- [x] 3.1 Switcher, flag, language menu, auth page and app specs pass — 89c3fe5
- [x] 3.2 Parity and label-coverage specs pass with the new `language.*` keys — 89c3fe5
- [x] 3.3 Production build succeeds — 89c3fe5

#### Manual

- [x] 3.4 On `/login` and `/register`, the flag dropdown sits next to the bottom link, switching reloads the page in the chosen language, and the choice survives closing and reopening the browser — 89c3fe5
- [x] 3.5 In the account menu, hovering the language item opens the submenu, the Right arrow key opens it from the keyboard, and switching reloads in the chosen language — 89c3fe5
- [x] 3.6 Flags render correctly on Windows and at 375 px; Polish labels do not break the header, the auth actions row or the nearby-map toolbar at 375 px — 89c3fe5

### Phase 4: E2E coverage

#### Automated

- [x] 4.1 The new spec passes against the local API and SPA — c087119
- [x] 4.2 The full E2E suite still passes in English — c087119
- [x] 4.3 SPA tests pass — c087119

#### Manual

- [x] 4.4 The trace of the new spec shows the reload after each switch and no console errors — c087119
