---
date: 2026-12-05T15:38:13+01:00
researcher: Claude (claude-opus-5-5)
git_commit: 4c7ff91
branch: switch-ui-language
repository: DominikBerniak/pigeon-watch
topic: "S-12 Switch UI language: what the EN/PL switch needs on top of the S-01 resource plumbing"
tags: [research, codebase, localization, culture-store, resource-service, ui-labels, resx, locale]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (claude-opus-5-5)
---

# Research: S-12 Switch UI language

**Date**: 2026-12-05T15:38:13+01:00
**Researcher**: Claude (claude-opus-5-5)
**Git Commit**: 4c7ff91 (main after #45; branch `switch-ui-language` has no commits of its own yet)
**Branch**: switch-ui-language
**Repository**: DominikBerniak/pigeon-watch

## Research Question

Roadmap slice S-12 (FR-021, `context/foundation/roadmap.md:236-248`, `context/foundation/prd.md:112`): the user can switch the UI language between English and Polish; the choice is stored in `localStorage` under `pigeonwatch.culture` and applied on later visits, with English when nothing is stored. How much of this does the S-01 plumbing already provide, what does adding Polish actually require (API, SPA, tests), and which user-visible text would a Polish `UiLabels.pl.resx` not cover?

## Summary

- **The plumbing exists; the switch does not.** The API serves any culture that has a satellite resx and falls back to English per key and per unknown culture. The SPA has `CultureStore.selected()` and `save()`, generated per-culture snapshots, and signal-based labels. Missing: `UiLabels.pl.resx`, any switcher UI, any production caller of `CultureStore.save()`, and a way for `ResourceService` to change culture after construction.
- **API work is one file plus one test case.** Adding `Api/BusinessObjects/Resources/UiLabels.pl.resx` should be picked up by SDK defaults (inferred, not built). The test case `[InlineData("pl")]` in `UiResourceTests.Unsupported_cultures_resolve_to_english` (`PigeonWatch/Api/UnitTests/UiResourceTests.cs:28`) will fail once it exists.
- **`ResourceService` cannot switch at runtime as written.** `requestedCulture` is a `readonly` field captured at construction (`resource.service.ts:25`), `load()` always requests it (`:61`), and `servedByApi` is set to `true` on the first API answer and never reset (`:26`, `:67`), so later snapshots are ignored (`:86`). The rendering side is reactive: labels are signals and the `translate` pipe is impure, so a service-level switch would re-render without a reload.
- **Partial translations behave differently on each side.** The API fills missing keys from English (`UiResourceService.cs:15-24`). The SPA applies a non-English snapshot as-is (`resource.service.ts:84-87`; generator `generate-resources.mjs:109-132` writes no English defaults into it), so a missing Polish key shows as the raw key until the API answers or if it fails.
- **Translation volume:** 396 keys, about 1,770 words / 10,160 characters of English values; 59 values contain positional placeholders (`{0}`), and no value uses plural syntax (counted from `UiLabels.resx`).
- **What a Polish resx alone will not translate** (inspected paths):
  - dates: no `LOCALE_ID` provider and no `registerLocaleData` anywhere in the SPA, so `DateTimePipe` (`'MMM d, y, HH:mm:ss'`, `date-time.pipe.ts:4,13`, 15 template uses) and the two `| date:'mediumDate'` uses print English month names;
  - the ban end date on the login page uses the **browser** locale (`login-page.ts:137`), not the app culture;
  - the ban-dialog datepicker calendar (month and day names, first day of week) comes from `NativeDateAdapter` with the default locale; its button labels are already translated;
  - Leaflet's zoom control keeps "Zoom in" / "Zoom out" (`map-view.ts:154-160` sets no zoom options);
  - count labels have one form only (`translate()` does positional substitution, `resource.service.ts:52-56`), which reads badly in Polish for e.g. `map.found`, `sighting.age.*`, `sighting.comments.titleWithCount`.
- **Already language-neutral:** hardcoded user-visible English in production SPA code was not found by the sweep (outside the dev-only kitchen sink); API error descriptions never reach the user (the SPA maps error codes to resx keys); status and criticality names, paginator buttons, datepicker buttons and the map attribution are resx keys.
- **Both roadmap questions for S-12 are still open** (`roadmap.md:245-246`); no earlier change recorded an answer.

## Detailed Findings

### API: how a culture is resolved

- `UiResourceService` reads labels through `ResourceManager` with base name `PigeonWatch.BusinessObjects.Resources.UiLabels` (`PigeonWatch/Api/BusinessLogic/Services/UiResourceService.cs:10`; `PigeonWatch/Api/BusinessObjects/UiResources.cs:5-6`, default culture `"en"`).
- Resolution (`UiResourceService.cs:29-48`), for the inspected path:
  - `CultureInfo.GetCultureInfo(culture, predefinedOnly: true)`; a `CultureNotFoundException` gives English. This bare catch is the open low audit finding A13 (`context/audits/observability/2026-10-30_verify-spa-error-reporting-seam.md:72`).
  - Empty or `en` (case-insensitive) gives English.
  - Otherwise `GetResourceSet(cultureInfo, createIfNotExists: true, tryParents: false)`; no satellite for that exact culture gives English. Parent cultures are not tried, so after adding `pl`, a request for `pl-PL` still gets English.
- Per-key merge: the service iterates the neutral set and takes `GetString(key, culture) ?? defaultValue` (`UiResourceService.cs:15-24`); the response culture is the one actually served (`:26`).
- There is no supported-culture list, no `AddLocalization` and no `RequestLocalization` middleware in `PigeonWatch/Api/WebApi.Host/Program.cs`; "supported" means "a satellite exists" (S-01 plan-review F9, `context/archive/2026-10-04-register-and-login/reviews/plan-review.md:127-134`).
- The BusinessObjects csproj has no `EmbeddedResource` items and no `.Designer.cs`; no `SatelliteResourceLanguages` or `InvariantGlobalization` is set in the Api csproj/props files (worker grep). A `UiLabels.pl.resx` beside the neutral file should therefore build a `pl` satellite. **Not verified by a build.**
- `GET /resources/{culture}` (`PigeonWatch/Api/WebApi/Controllers/ResourcesController.cs:10-25`): `[AllowAnonymous]`, `Cache-Control: public, max-age=300`, `Content-Language: <served culture>`, body `{ culture, labels }`. Every input answers 200; no input returns 400 or 404 (`UiResourceTests.cs:26-43`).
- Invariant form binding (`InvariantCultureFormValueProviderFactory`, decided in attach-sighting-photo, `context/archive/2026-11-03-attach-sighting-photo/change.md:18`) is independent of UI labels; the API never sets the thread culture from the request.

### SPA: boot flow and label reading

- Generator `PigeonWatch/Frontend/scripts/generate-resources.mjs` runs on `prestart`, `prebuild` and `pretest` (`package.json:6,8,11`). It reads `UiLabels*.resx`, lowercases the culture, fails on duplicate keys and on non-English keys missing from English, and writes `generated/ui-labels.<culture>.json` plus `snapshots.ts` (`supportedCultures`, eager `en`, lazy `import()` for other cultures). `generated/` is gitignored. Today `supportedCultures = ['en']`.
- `CultureStore` (`src/app/core/resources/culture-store.ts`): key `pigeonwatch.culture` (`:5`); `selected()` lowercases the stored value and returns it only if it is in `SUPPORTED_CULTURES`, otherwise `en` (`:17-25`); storage exceptions are reported once as `fallback`/`storage.culture` (`:35-47`). `save(culture)` exists (`:27-33`), does not validate, and has no caller outside specs. `navigator.language` is not read anywhere.
- `ResourceService` (`src/app/core/resources/resource.service.ts`):
  - constructor applies English synchronously (`:32`), then lazy-loads the stored culture's snapshot if it is not `en` (`:34-36`);
  - `load()` fetches `GET {apiUrl}/resources/{requestedCulture}` with `SKIP_AUTH` and `SKIP_WARMUP` (`:59-63`); on success it applies the served culture and labels (`:67-68`), on failure it keeps what is shown and reports `labels.load.failed` (`:71-74`);
  - `apply()` sets the `culture` and `labels` signals and `document.documentElement.lang` (`:97-101`);
  - started fire-and-forget by `provideAppInitializer` in `app.config.ts:23-26`.
- Consequences for a stored `pl`: English renders first until the snapshot chunk or the API answers (`:32`); if the deployed API has no `pl` satellite it answers `en`, which overrides the Polish snapshot (`:67-68`).
- Reading labels: the impure `translate` pipe (`translate.pipe.ts:4-9`) and `ResourceService.translate()` inside `computed()` in components. A missing key returns the key and warns once (`resource.service.ts:42-46`, `:103-108`). The app is zoneless, so signal changes drive re-rendering.
- `MatPaginatorIntl` and `MatDatepickerIntl` subclasses (`admin-paginator-intl.ts`, `sighting-list-paginator-intl.ts`, `admin-datepicker-intl.ts`) re-read labels in an `effect()` and emit `changes`, so they follow a label change.

### Where a switcher could live

- The header (`src/app/app.html:3-42`) renders only for a logged-in user; its account menu holds Profile, Moderation (admin) and Log out (`:30-38`). No header renders on `/login` and `/register`; the guest shell shows only the brand (`app.html:58-60`).
- The resources endpoint is anonymous and labels come from bundled snapshots, so login and register can render in either language before the API answers (S-01 `plan-brief.md:42`). A pre-login switcher is technically possible but would need a new place in the guest layout.
- No language switcher, language-related key or `CultureStore.save()` call exists in production code (worker grep of `src` for language/switcher terms).

### Text a Polish resx will not cover

- **Locale-sensitive formatting** (no `LOCALE_ID`, `MAT_DATE_LOCALE` or `registerLocaleData` found in `src`):
  - `DateTimePipe` with fixed format `'MMM d, y, HH:mm:ss'` and `inject(LOCALE_ID)` (`src/app/shared/ui/date-time/date-time.pipe.ts:4,8,13`); 15 template uses, e.g. `warning-banner.html:10`, `admin-user-page.html:83,115,118,126`, `sighting-detail-page.html:169`, message and comment tooltips.
  - Angular `DatePipe` `'mediumDate'` at `admin-user-page.html:5` and `user-badges.html:9`.
  - `formatBanDate` uses `new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })` (`src/app/features/auth/login-page/login-page.ts:137`), i.e. the browser locale.
  - `DayMonthYearDateAdapter` (`src/app/features/admin/day-month-year-date-adapter.ts:10-58`) fixes `dd/MM/yyyy` for input and display; calendar names come from the adapter locale (Material default behaviour, not checked in `node_modules`).
  - `date-time.pipe.spec.ts:10` pins `LOCALE_ID` `en-US`.
  - `LOCALE_ID` is a static injection token: making it follow a runtime switch needs either a reload on switch or passing the culture to the pipes and adapter. This was deferred earlier (sighting-detail-ui-contract, `context/archive/2026-10-18-sighting-detail-ui-contract/plan.md:40,277`).
- **Leaflet zoom control**: default "Zoom in" / "Zoom out" titles (`src/app/shared/map/map-view/map-view.ts:154-160`; Leaflet `leaflet-src.js:5493,5501`). Attribution and marker titles are already translated (`map-view.ts:84-85,228`).
- **Plurals**: positional substitution only (`resource.service.ts:52-56`; rule in `PigeonWatch/Frontend/CLAUDE.md:175`). Single-form count labels include `map.found`, `list.page.titleWithCount`, `sighting.comments.titleWithCount`, `sighting.age.minutes/hours/days`, the cooldown seconds and `admin.users.warnings`.
- **Numbers**: arguments are `String(arg)`; coordinates use `toFixed` with a dot (`sighting-detail-page.ts:221-222`, `location-picker.ts:62-63`).
- **Page title**: `index.html:5` is the brand; only the sighting detail page sets a title, from resx keys (`sighting-detail-page.ts:252-263`).

### Already covered by keys (no extra work)

- Production templates and TS: the regex sweep found no user-visible hardcoded English outside `src/app/dev/` (kitchen sink, excluded from production builds by `dev-routes.prod.ts`, `angular.json:101-102`). Literal `·` separators and console/`Error` messages are not translated and need no translation. The sweep did not read all 49 non-dev templates line by line.
- API error `Description` strings (about 70, in `BusinessLogic/Services/*`) go into ValidationProblemDetails (`FailureLoggingControllerBase.cs:109-118`) but the SPA reads only error codes (`src/app/shared/http/problem-details.ts:3-9`) and maps them to keys (`auth-errors.ts`, `admin-errors.ts`, `sighting-errors.ts`, `comment-errors.ts`, `message-errors.ts`). User and admin content (ban reason, display names, messages) is shown verbatim and is not UI text.
- Status and criticality names: enum-to-key maps in `src/app/features/sightings/sighting.types.ts:143-159`.

### Tests affected by adding `pl`

- **Will fail:** `UiResourceTests.cs:28` `[InlineData("pl")]` in `Unsupported_cultures_resolve_to_english`.
- **Side effect:** `src/app/core/fallback-reporting.spec.ts:45` deletes `snapshots['pl']` in `afterEach` and `:70` overwrites it; with a generated `pl` loader this mutates the shared module object for later tests in the same worker.
- **Already prepared:** `culture-store.spec.ts:11` and `fallback-reporting.spec.ts:26` use `SUPPORTED_CULTURES = ['en','pl']`; `generate-resources.spec.ts:94-106` covers a `pl` file in a temp directory.
- **No parity check:** `label-coverage.spec.ts` checks keys against the English snapshot only (`:17`, `:97-103`); nothing checks that every English key has a Polish value.
- **E2E:** about 167 locators across 12 files under `PigeonWatch/Frontend/tests/e2e/` use English text or accessible names (counted by grep for `getByText`, `name:`, `toHaveText`, `toContainText`, `getByLabel`, `getByPlaceholder`); none of these files or `playwright.config.ts` sets `pigeonwatch.culture` or a locale, so they keep passing while English stays the default.
- No architecture test references resources or culture.

## Code References

- `PigeonWatch/Api/BusinessLogic/Services/UiResourceService.cs:10-48` - ResourceManager lookup, culture resolution, per-key English merge
- `PigeonWatch/Api/WebApi/Controllers/ResourcesController.cs:10-25` - anonymous `GET /resources/{culture}`, cache and Content-Language headers
- `PigeonWatch/Api/UnitTests/UiResourceTests.cs:26-43` - unsupported cultures resolve to English, includes `pl`
- `PigeonWatch/Api/BusinessObjects/Resources/UiLabels.resx` - 396 neutral (English) keys
- `PigeonWatch/Frontend/scripts/generate-resources.mjs:109-132` - per-culture JSON and `snapshots.ts`, no English merge
- `PigeonWatch/Frontend/src/app/core/resources/culture-store.ts:5-47` - `pigeonwatch.culture`, `selected()`, unused `save()`
- `PigeonWatch/Frontend/src/app/core/resources/resource.service.ts:22-101` - culture fixed at construction, `servedByApi` latch, `apply()` sets `lang`
- `PigeonWatch/Frontend/src/app/app.config.ts:23-26` - fire-and-forget label load at boot
- `PigeonWatch/Frontend/src/app/app.html:3-42,58-60` - logged-in header and account menu; guest shell has only the brand
- `PigeonWatch/Frontend/src/app/shared/ui/date-time/date-time.pipe.ts:4-14` - fixed English-month format via `LOCALE_ID`
- `PigeonWatch/Frontend/src/app/features/auth/login-page/login-page.ts:132-138` - ban date in browser locale
- `PigeonWatch/Frontend/src/app/features/admin/day-month-year-date-adapter.ts:10-58` - datepicker adapter
- `PigeonWatch/Frontend/src/app/shared/map/map-view/map-view.ts:154-160` - Leaflet map created with default zoom control
- `PigeonWatch/Frontend/src/app/core/fallback-reporting.spec.ts:45,70` - mutates the shared `pl` snapshot loader

## Architecture Insights

- Labels have one source, the API's `UiLabels*.resx`; the SPA bundles generated snapshots for instant render and lets the API answer win. Adding a culture is a file drop on both sides, by design (`PigeonWatch/Api/CLAUDE.md:29,238-244`; `PigeonWatch/Frontend/CLAUDE.md:172-177`).
- Keys follow `<area>.<group>.<name>`; values use positional `{0}` placeholders only, no ICU or plural syntax (`Frontend/CLAUDE.md:175`). Polish plural forms would need either a rule change or wording that avoids the count agreement.
- Templates contain no literal text, enforced by `label-coverage.spec.ts` (only `·` allowed; `src/app/dev/` exempt). Runtime-chosen keys need their own existence check, as `sighting.types.spec.ts` does.
- Date formatting is the one area that never went through labels: it relies on `LOCALE_ID`, which nobody provides.

## Historical Context (from prior changes)

- `context/archive/2026-10-04-register-and-login/plan-brief.md:19,41-42,58,65` - S-01 built the resource seam so that S-12 "only adds `UiLabels.pl.resx` + a switcher"; the culture rule and unused `save()` are at `plan.md:36,80,548`. Current verdict: partially supported. The API side holds; the SPA side also needs a runtime switch in `ResourceService` and a snapshot merge for partial translations.
- `context/archive/2026-10-04-register-and-login/reviews/impl-review.md:49-57` - `predefinedOnly: true` so invented tags cannot grow the culture cache.
- `context/archive/2026-10-10-edit-profile-name/plan.md:14,46` - noted that adding `UiLabels.pl.resx` breaks the unsupported-culture test. Still true (`UiResourceTests.cs:28`).
- Every slice from edit-profile-name to admin-moderate-users added English keys only (e.g. `context/archive/2026-12-01-admin-moderate-users/plan.md:75`; `context/archive/2026-11-07-comment-on-sighting/research.md:44,153`), so S-12 translates the whole backlog of 396 keys at once, as the roadmap risk predicted (`roadmap.md:247`).
- `context/archive/2026-10-17-nearby-map-review-fixes/plan.md:41,258` - a longer label could wrap the map toolbar at 375 px again; recheck with Polish.
- `context/archive/2026-10-18-sighting-detail-ui-contract/plan.md:40,277` - culture-aware date formatting deferred; still not done.
- `context/archive/2026-10-27-spa-error-reporting-seam/plan.md:168-180` - culture storage failures reported once per session, never with the value.
- `context/archive/2026-11-03-attach-sighting-photo/change.md:18` - invariant form binding after pl-PL rejected `52.2297`.

## Related Research

- `context/archive/2026-10-17-nearby-map-review-fixes/research.md:49` - toolbar wrapping risk with longer labels
- `context/archive/2026-11-01-filter-sightings-nearby/research.md:76` - label-coverage spec behaviour
- `context/archive/2026-11-01-urgency-ranked-sighting-list/research.md:88` - label-coverage exemptions

## Open Questions

Product decisions for `/10x-plan` (owner: user, from `roadmap.md:245-246` unless noted):

1. **Switcher before login?** Only the logged-in header exists today; a guest-visible switcher needs a spot in the guest layout on `/login` and `/register`.
2. **Translation policy for later slices:** S-12 translates all 396 keys; must each later slice add Polish values for its own keys (and should a test enforce en/pl key parity)?
3. **Dates** (not on the roadmap): should dates follow the UI language (Polish month names via `registerLocaleData` and `LOCALE_ID` or a culture-aware pipe), and should the login ban date stop using the browser locale?
4. **Runtime switch or reload** (not on the roadmap): switching labels in place is possible with a new `ResourceService` method; making `LOCALE_ID`-based formatting follow it is simplest with a page reload.
5. **Plurals** (not on the roadmap): keep single-form count labels with neutral Polish wording, or add plural support to `translate()`.
6. **Leaflet zoom labels** (not on the roadmap): translate them through new keys, or accept English tooltips on two map buttons.

Technical gaps (unverified, cheap to check during planning or implementation):

- That a `UiLabels.pl.resx` builds and is served as `pl` (inferred from SDK defaults; no build was run).
- That Material's `NativeDateAdapter` takes its locale from `LOCALE_ID` when `MAT_DATE_LOCALE` is absent (Material default behaviour, not checked in `node_modules`).
- Whether every `resources.translate()` call site sits inside `computed()` or a template; a call captured once in an event handler or field initializer would not follow a runtime switch. Not audited.
