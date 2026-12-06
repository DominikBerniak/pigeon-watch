<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Switch UI Language (S-12)

- **Plan**: context/changes/switch-ui-language/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

## Verification run during review

- `dotnet build PigeonWatch/Api/PigeonWatchApi.slnx`: pass (0 errors)
- `dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj`: pass (912/912)
- `dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj`: pass (296/296)
- `node scripts/generate-resources.mjs`: pass (en, pl, 401 keys)
- `npm test -- --watch=false`: pass (108 files, 1585 tests)
- `npm run build`: pass
- `npx playwright test` (4.1, 4.2): not re-run. The local API at :5285 was not running during the review. These rely on the implementation's own run (c087119).

Unplanned files were all benign: `angular.json` (budget 570 to 580 kB, measured and documented in Frontend CLAUDE.md), `_tokens.scss` (flag and selected-surface tokens, required by the token rule), `register-page.ts` (imports the template change needs), `roadmap.md` (S-12 status bookkeeping).

## Findings

### F1 — Switcher checks a different culture source than LOCALE_ID, so users can get stuck

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/core/resources/culture-switcher.ts:23, PigeonWatch/Frontend/src/app/shared/ui/language-menu/language-menu.ts:35
- **Detail**: `LOCALE_ID` and the label request come from `CultureStore.selected()`. The switcher's same-culture check and the menu's `current`/`aria-checked`/`disabled` use `ResourceService.culture()`. That value starts as `en` and becomes whatever the API answers (`resource.service.ts:67-68`), and the API answers `en` for a culture it has no resx for. Suppose `pl` is stored but `culture()` ends up `en`: an API deployed without the satellite (see the plan's Migration Notes), a rollback, or both the snapshot chunk and the API failing. Then labels are English, dates are Polish, English shows as checked and disabled, and `switchTo('en')` returns early. Picking Polski saves `pl` again and reloads into the same state. The only way out is clearing localStorage. The same early return also swallows a fast click on English before the lazy `pl` snapshot resolves. The plan prescribed `ResourceService.culture()`, so this is a plan flaw, not drift.
- **Fix**: Compare against `CultureStore.selected()` (the stored culture that drives `LOCALE_ID` and the request) in `CultureSwitcher.switchTo` and `LanguageMenu.current`, and add a switcher spec with `pl` stored while `ResourceService.culture()` is `en`.
  - Strength: One source of truth for "current culture", the same one `app.config.ts` already uses. Picking English then always saves `en` and recovers.
  - Tradeoff: In the stuck state the menu marks Polski as current while labels are English. That accurately shows what is stored, but it may look odd.
  - Confidence: HIGH — `CultureStore` is already injected next to `ResourceService` in the switcher.
  - Blind spot: Haven't checked whether other code reads `ResourceService.culture()` as "the user's choice".
- **Decision**: FIXED — compared against the injected `LOCALE_ID` (resolved from `CultureStore.selected()` at boot) instead of `ResourceService.culture()`, in `CultureSwitcher.switchTo` and `LanguageMenu.current`; this also covers another tab storing the target culture. Two new switcher specs (the fallen-back-labels case, the other-tab case); Frontend CLAUDE.md updated. SPA suite 1587/1587.

### F2 — Current language is disabled, so keyboard and screen-reader users never reach the checked item

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/shared/ui/language-menu/language-menu.html:11
- **Detail**: `[disabled]="isCurrent"` without `disabledInteractive` gives the item the native `disabled` attribute. `MatMenu`'s `FocusKeyManager` skips it (`skipPredicate(item => item.disabled && !item.disabledInteractive)`, `@angular/material/fesm2022/menu.mjs:405`). With two languages, arrow keys reach only the unchecked item, so the `menuitemradio`/`aria-checked` state is never announced.
- **Fix**: Add `disabledInteractive` to the item (it stays focusable and is exposed as `aria-disabled`), keep the early return in `switchTo`, and update `language-menu.spec.ts:66`.
- **Decision**: FIXED — `disabledInteractive` on the current item, `select()` ignores the current culture, spec asserts `aria-disabled` and `tabindex="0"`; Frontend CLAUDE.md updated.

### F3 — LOCALE_ID wiring is untested, and supported cultures aren't tied to registered locale data

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/app.config.ts:21,26
- **Detail**: No spec exercises the `LOCALE_ID` factory or `registerLocaleData(localePl)`. The pipe and login specs provide `LOCALE_ID` themselves and register locale data themselves, and the E2E spec asserts no date. Dropping either line from `app.config.ts` keeps every test green. Separately, `SUPPORTED_CULTURES` is generated from whatever `UiLabels*.resx` files exist, but locale data is registered only for `pl`. A third resx (for example `de`) would make a stored `de` the `LOCALE_ID`, and every date pipe would throw "Missing locale data". `label-parity.spec.ts` would not catch it.
- **Fix**: Add a spec asserting every entry in `supportedCultures` has registered locale data, plus one that the app config resolves `LOCALE_ID` to `pl` when `pl` is stored.
  - Strength: Turns the "add a resx and it just works" promise of the S-01 seam into a guarded one. Catches a removed provider.
  - Tradeoff: Needs `appConfig` (or the provider extracted from it) importable in a spec without bootstrapping the whole app.
  - Confidence: MED — extracting the locale provider into its own exported constant may be needed to test it cleanly.
  - Blind spot: Haven't checked how `getLocaleData`/`findLocaleData` behaves for region tags in the Angular version in use.
- **Decision**: FIXED — `app.config.ts` exports `cultureLocaleData` (registered in a loop) and `localeIdProvider`; new `src/app/app.config.spec.ts` checks locale data for every bundled non-English culture (seen red with the map emptied), `localeIdProvider` in `appConfig`, and `LOCALE_ID` from the stored culture or `en`; Frontend CLAUDE.md records the rule.

### F4 — Account menu Language item has no flag, unlike the plan

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: PigeonWatch/Frontend/src/app/app.html:36-43
- **Detail**: Plan Phase 3 #5 says the item is "labelled `language.label` with the current flag". The implementation renders plain text, and `app.spec.ts` asserts `app-flag` is absent. Frontend CLAUDE.md documents "plain text with no flag", but the plan does not record the decision.
- **Fix**: Add a one-line addendum to Phase 3 #5 in the plan recording the no-flag decision and its reason.
- **Decision**: FIXED — addendum after Phase 3 #5 in plan.md records the no-flag decision (menu consistency: the other account-menu items carry no icons).

### F5 — Frontend CLAUDE.md still says the ban date uses the browser locale

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: PigeonWatch/Frontend/CLAUDE.md:136
- **Detail**: The "Banned login" bullet says "the end as a medium date in the browser locale". Phase 2 changed `formatBanDate` to `formatDate(…, 'mediumDate', LOCALE_ID)`, and the "Dates and times" bullet was updated, but this one was not.
- **Fix**: Replace "in the browser locale" with "in `LOCALE_ID`".
- **Decision**: FIXED — Frontend CLAUDE.md "Banned login" now says the end date is formatted in `LOCALE_ID`.

### F6 — E2E spec repeats the login instead of using helpers/session.ts

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: PigeonWatch/Frontend/tests/e2e/switch-language.spec.ts:15-57
- **Detail**: Frontend CLAUDE.md says new specs use the shared helpers. The spec writes its own Polish login, because `logIn` hard-codes English labels. It loses the helper's stop on a rejected login, and it requires the first `POST auth/login` to answer 200, so a cold-start 503 that the warm-up interceptor would retry fails the test. It also repeats the `E2E_USERNAME`/`E2E_PASSWORD` check from `auth.setup.ts`.
- **Fix**: Give `logIn` optional label parameters (email, password, submit), use them here, and keep the Polish strings matching the resx.
- **Decision**: FIXED — `logIn` takes an optional `LoginLabels` (default `englishLoginLabels`); `switch-language.spec.ts` logs in through it with Polish labels from `UiLabels.pl.resx`, dropping the inline login and its strict first-200 check. Verified by `tsc` over the spec, the helper and the other `logIn` callers and by `playwright test --list`; not run against the app (local API down).

### F7 — Language menu panel has no accessible name, and the checked state has a weak visual cue

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: PigeonWatch/Frontend/src/app/shared/ui/language-menu/language-menu.html:1, language-menu.scss:11-16
- **Detail**: `<mat-menu>` has no `ariaLabel`, and `MatMenuTrigger` sets only `aria-expanded`/`aria-controls`. The account menu has the same gap. The current language shows only as a light `--pw-color-selected-surface` background plus semibold weight, with no check mark.
- **Fix**: Bind `[ariaLabel]` on the `mat-menu` from `language.label`. Optionally add a check glyph to the current item, which would also help once F2 keeps it focusable.
- **Decision**: FIXED — `mat-menu` gets `[aria-label]` from `language.label` (spec asserts the `role="menu"` panel name); no check glyph added; Frontend CLAUDE.md updated.
