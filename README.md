# PigeonWatch

A map-based coordination app for a city pigeon and bird rescue community. Members report distressed birds, follow each rescue through a status workflow, discuss sightings and message the reporter without exposing contact details. An admin keeps the map clean.

**Live:** [wonderful-sea-07000d90f.6.azurestaticapps.net](https://wonderful-sea-07000d90f.6.azurestaticapps.net). The API runs on the Azure App Service free tier, so the first request after an idle period can take a while. The app shows a warm-up panel while it starts.

## What it does

- **Accounts:** register, log in and log out. Edit your display name and change your password.
- **Report a sighting:** name (optional), description, behaviour, a location picked on a map, status, criticality, and an optional photo.
- **Find sightings nearby:** a map of open sightings within 10 km, filterable by status and criticality. There is also a list ordered by urgency, which combines criticality and time since reported.
- **Follow a rescue:** the reporter moves the status along a fixed graph: Spotted, Caught, At the vet, In home care, Awaiting adoption, then one of Adopted, Released, Passed away or Not found. The location never changes after creation. The description locks once another member comments or a message thread exists.
- **Comments and messages:** comment on any sighting. Message a sighting's reporter in a thread with unread counts, without either side seeing an email address.
- **Moderation:** an admin can remove and restore sightings, and can message, warn or ban members. A ban hides the member's sightings and blocks their requests.
- **Anti-spam:** separate cooldowns between a user's sighting reports and between their comments.
- **Languages:** English and Polish, switchable before and after login and remembered in the browser.

## Stack

| Part | Technology | Hosting |
| --- | --- | --- |
| API | ASP.NET Core (.NET 10), EF Core, ASP.NET Core Identity (bearer tokens), layered solution with architecture tests | Azure App Service (F1) |
| Data | Azure SQL Database; photos in Azure Blob Storage | Azure |
| Frontend | Angular 22, Angular Material, Leaflet with OpenStreetMap tiles | Azure Static Web Apps |
| CI/CD | GitHub Actions: PR checks, migrations, then deploy on merge to `main` | GitHub |

## Repository layout

```
PigeonWatch/
  Api/        ASP.NET Core solution (PigeonWatchApi.slnx): WebApi.Host, WebApi, DependencyInjection,
              BusinessLogic, Data, BusinessObjects, plus ArchitectureTests, UnitTests, IntegrationTests
  Frontend/   Angular app; unit specs next to the code, Playwright E2E specs in tests/e2e/
context/
  foundation/ product and project documents (see below)
  archive/    one folder per delivered change: research, plan, implementation review
.github/workflows/  PR checks, API deploy, frontend deploy
.githooks/  pre-commit gate (typecheck, related specs, dotnet build and tests for staged files)
```

## How it was built

PigeonWatch was built with an AI coding agent, driven by written context rather than ad-hoc prompts.

- **Product and project documents** in [`context/foundation/`](context/foundation/):
  - [`prd.md`](context/foundation/prd.md): requirements, business logic, access control and non-goals.
  - [`roadmap.md`](context/foundation/roadmap.md): vertical slices in dependency order, with milestone history.
  - [`tech-stack.md`](context/foundation/tech-stack.md) and [`infrastructure.md`](context/foundation/infrastructure.md): the stack choice and the hosting decision.
  - [`test-plan.md`](context/foundation/test-plan.md) and [`test-stack.md`](context/foundation/test-stack.md): the test strategy and E2E setup.
  - [`lessons.md`](context/foundation/lessons.md): recurring rules learned along the way.
- **One change per slice.** Each roadmap slice went through research, a plan, phased implementation and an implementation review against the plan. The results are kept in [`context/archive/`](context/archive/).
- **Agent rules** live next to the code: [`PigeonWatch/CLAUDE.md`](PigeonWatch/CLAUDE.md), [`PigeonWatch/Api/CLAUDE.md`](PigeonWatch/Api/CLAUDE.md) and [`PigeonWatch/Frontend/CLAUDE.md`](PigeonWatch/Frontend/CLAUDE.md). They cover the layer rules, UI rules, the API contract and test conventions.

Milestone M-01 "Rescue coordination MVP" (all must-have requirements) is complete. Flock locations are planned for M-02.

## Tests

- **API:** architecture tests for the layer and coding rules, unit tests, and integration tests that drive the real HTTP pipeline on SQLite in-memory.
- **Frontend:** Vitest unit and component specs, including an en/pl label parity check and a design-token style check.
- **End to end:** Playwright specs against the running app. They cover reporting a sighting and seeing it on the map, photos, filters, the list, comments, messages, editing with the lock, admin removal and moderation, error reporting and the language switch.

CI runs the API build and tests and the frontend production build and unit tests on every pull request to `main`.

## Running locally

Prerequisites: .NET 10 SDK, Node.js with npm, and SQL Server LocalDB (Windows).

**API** (from the repo root):

```
dotnet tool restore
dotnet user-secrets set "ConnectionStrings:Default" "<LocalDB connection string>" --project PigeonWatch/Api/WebApi.Host/PigeonWatch.WebApi.Host.csproj
dotnet ef database update --project PigeonWatch/Api/Data/PigeonWatch.Data.csproj --startup-project PigeonWatch/Api/WebApi.Host/PigeonWatch.WebApi.Host.csproj
dotnet run --project PigeonWatch/Api/WebApi.Host/PigeonWatch.WebApi.Host.csproj
```

The API listens on `http://localhost:5285`. In Development, photos are stored in a local folder. To grant the Admin role, list a registered email under `Moderation:AdminEmails` in user-secrets and restart the API.

**Frontend** (from `PigeonWatch/Frontend`):

```
npm ci
npm start
```

The app opens on `http://localhost:4200`, the only origin the API allows.

**Tests:**

```
dotnet test PigeonWatch/Api/UnitTests/PigeonWatch.UnitTests.csproj
dotnet test PigeonWatch/Api/IntegrationTests/PigeonWatch.IntegrationTests.csproj
dotnet test PigeonWatch/Api/ArchitectureTests/PigeonWatch.ArchitectureTests.csproj
cd PigeonWatch/Frontend
npm test -- --watch=false
npx playwright test
```

The E2E suite needs the API running, plus test accounts in `PigeonWatch/Frontend/.env`. The variables are described in [`context/foundation/test-stack.md`](context/foundation/test-stack.md).

**Pre-commit gate** (once per clone):

```
git config core.hooksPath .githooks
```
