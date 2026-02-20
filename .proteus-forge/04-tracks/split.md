# Proteus Forge — Track Split Overview

**Stage:** Split
**Generated:** 2026-02-20
**Total Tasks:** 37 across 6 tracks

---

## Track Summary

### track-shared — Monorepo Foundation (1 task)

**Managed by:** Lead (not delegated)

The shared track contains a single task — scaffolding the entire monorepo structure. `task-001` creates the root `package.json` with npm workspaces, all top-level directories (`server/`, `packages/`, `manifests/`, `migrations/`, `.github/`), and cross-cutting config files (`.eslintrc.json`, `.prettierrc.json`, `.nvmrc`, `.gitignore`). This task has **no dependencies** and is the prerequisite for every other track. It must complete first.

The Lead handles this directly to ensure the directory contract is correct before any team is dispatched.

---

### track-data — Database, Redis, and Repository Layer (8 tasks)

**Tasks:** task-002, task-004, task-005, task-006, task-007, task-008, task-009, task-010

The data track owns all database infrastructure and data access code. It begins with writing the 11 node-pg-migrate migration files that define the `packer` schema (task-002), then builds the DatabaseService and schema registry (task-004), the Migration Runner and RedisService (task-005), and all five repository classes: User, Session, Activity+Snapshot, and UserSettings (tasks 006–009). The track closes with the DataRetentionManager service (task-010) which depends on the activity and session repositories being complete.

**Key responsibilities:**

- All 11 database migration files in `migrations/`
- `server/database/` — DatabaseService, RedisService, MigrationRunner, schema-registry
- `server/repositories/` — UserRepository, SessionRepository, ActivityRepository, SnapshotRepository, UserSettingsRepository
- `server/services/retention.service.js` — scheduled data cleanup

---

### track-backend — Express Server, Services, Routes, and WebSockets (19 tasks)

**Tasks:** task-003, task-011–task-028

The backend track is the largest and owns all application-level logic: configuration loading (task-003), external service integrations (FCM token, Azure AD, notifications — tasks 011–013), business logic services (time tracking, session lifecycle, auth, security audit, station state — tasks 014–017), the full Express middleware pipeline (task-018), WebSocket auth middleware (task-019), all REST route handlers (tasks 020–025), Socket.IO event handlers (task-026), observability infrastructure (task-027), and finally the server bootstrap wiring everything together (task-028).

`task-003` (ConfigurationService) is unique within the backend track in that it depends only on `task-001` and produces a shared dependency consumed by nearly every other backend task.

`task-028` (Server Bootstrap) is the final integration task — it depends on all route, middleware, and service tasks being complete, and is the last task to execute in the backend track.

**Key responsibilities:**

- `server/config/` — ConfigurationService with Azure App Config and Key Vault fallback
- `server/services/` — FCM token, Azure AD token, notifications, time tracking, session, auth, security audit, station state, health
- `server/middleware/` — CORS, request logger, validation, error handler, rate limiting, security headers, auth, WebSocket auth
- `server/routes/` — health, auth, users, reports, logs, error-report, audit, MES proxy
- `server/websocket/` — Socket.IO event handlers
- `server/observability/` — pino logger, Prometheus metrics, OpenTelemetry tracing
- `server/server.js` — main entry point and bootstrap orchestration

---

### track-frontend — React SPAs and Shared Library (3 tasks)

**Tasks:** task-029, task-030, task-031

The frontend track builds three npm workspace packages. `task-029` creates `packages/shared/` — the `@packing/shared` internal library containing the WebSocket event constants, API client, auth functions, React contexts (Auth, WebSocket), hooks (useToast, useLocalStorage), ErrorBoundary, error reporter, and shared utilities. Both application packages depend on it.

`task-030` builds the packer station React SPA (`packages/packer-app/`) and `task-031` builds the supervisor dashboard React SPA (`packages/supervisor-app/`). These two apps are independent of each other and can be built in parallel once the shared library is complete.

**Key responsibilities:**

- `packages/shared/` — @packing/shared: API client, WebSocket client, auth, hooks, contexts, utilities
- `packages/packer-app/` — Packer workstation SPA (barcode scanning, box management, help requests)
- `packages/supervisor-app/` — Supervisor dashboard SPA (station monitoring, user management, analytics)

---

### track-devops — Docker, Kubernetes, CI/CD, and Environment Config (4 tasks)

**Tasks:** task-032, task-033, task-034, task-035

The devops track covers all infrastructure and deployment concerns. `task-032` creates the multi-stage Dockerfile, externalized `nginx.conf` (with WebSocket proxy and SPA routing), and `supervisord.conf`. `task-033` creates all Kustomize manifests (base + dev/staging/prod overlays including HPA for prod). `task-034` authors all four GitHub Actions workflows (ci, deploy-dev, deploy-staging, deploy-prod) using OIDC federated credentials. `task-035` creates environment documentation (`.env.example`, `.env.test`) and `vitest.config.js` for workspace-wide test coverage.

Tasks 032 and 033 both depend only on `task-001` and can run in parallel with wave-2 data and backend tasks. `task-034` depends on Docker and K8s manifests (032, 033) being complete. `task-035` depends only on the scaffold.

**Key responsibilities:**

- `Dockerfile`, `nginx.conf`, `supervisord.conf` — containerization
- `manifests/` — Kustomize base and all three environment overlays
- `.github/workflows/` — all four CI/CD workflows
- `.env.example`, `.env.test`, `vitest.config.js` — environment and test configuration

---

### track-qa — Integration and End-to-End Testing (2 tasks)

**Tasks:** task-036, task-037

The QA track can only begin after the full application is assembled. `task-036` writes seven integration test scenarios using testcontainers-node (real PostgreSQL + Redis, no mocks) covering auth flows, user management, WebSocket session lifecycle, rate limiting, health checks, reports, and error reporting. `task-037` writes five Playwright E2E scenarios (packer login, supervisor dashboard, help request flow, error reporting, token refresh) using chromium with stubs for external cloud services.

Both tasks are independent of each other and can run in parallel once the server, backend, and frontend tracks are all complete.

**Key responsibilities:**

- `tests/integration/` — testcontainers-based integration test suite
- `tests/e2e/`, `playwright.config.js` — Playwright E2E test suite

---

## File Ownership Map

| Track          | Owned Paths                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| track-shared   | `package.json`, `.nvmrc`, `.gitignore`, `.eslintrc.json`, `.prettierrc.json`, `server/`, `packages/`, `manifests/`, `migrations/`, `.github/`                    |
| track-data     | `migrations/`, `server/database/`, `server/repositories/` (all files), `server/services/retention.service.js`                                                    |
| track-backend  | `server/config/`, `server/services/` (excl. retention), `server/middleware/`, `server/routes/`, `server/websocket/`, `server/observability/`, `server/server.js` |
| track-frontend | `packages/shared/`, `packages/packer-app/`, `packages/supervisor-app/`                                                                                           |
| track-devops   | `Dockerfile`, `nginx.conf`, `supervisord.conf`, `manifests/`, `.github/workflows/`, `.env.example`, `.env.test`, `vitest.config.js`                              |
| track-qa       | `tests/integration/`, `tests/e2e/`, `playwright.config.js`                                                                                                       |

> **Note:** `manifests/` is scaffolded (directory only) by track-shared (task-001) but all manifest _content_ is owned by track-devops (task-033). `server/` is scaffolded by track-shared but all files within it are owned by track-data or track-backend. `migrations/` is scaffolded by track-shared but all migration files are owned by track-data. No file content appears in more than one track.

---

## Track Dependencies

The dependency graph is a DAG with the following layering:

```
track-shared
    ├── track-data          (depends on: track-shared + track-backend[task-003])
    ├── track-backend       (depends on: track-shared + track-data)
    ├── track-frontend      (depends on: track-shared)
    └── track-devops        (depends on: track-shared)
              └── track-qa  (depends on: track-backend + track-frontend + track-devops)
```

**Execution order constraints:**

1. **track-shared** must complete first — all tracks depend on the scaffold.
2. **track-data** and **track-backend** are interdependent at the task level: `task-003` (ConfigurationService, backend discipline) must complete before `task-004` (DatabaseService). Within each track's internal task sequence, the execution waves defined in plan.json govern ordering. The tracks can be run concurrently at the file-ownership level since they own separate directories.
3. **track-frontend** and **track-devops** can proceed in parallel with each other and with data/backend work (both depend only on track-shared).
4. **track-qa** must wait until track-backend, track-frontend, and track-devops are all complete — integration and E2E tests require the assembled, runnable application.

---

## Shared Track: Lead Responsibilities vs. Teammate Work

**The Lead handles directly (track-shared):**

- `task-001` — Monorepo scaffold: `package.json` (workspaces), root tsconfig, `.eslintrc.json`, `.prettierrc.json`, `.nvmrc`, `.gitignore`, and all top-level directory structure.

The Lead completes this task first and in isolation. Once the directory contract is established, all five discipline tracks can receive their assignments and proceed independently within their owned file boundaries.

**Teammates build (tracks: data, backend, frontend, devops, qa):**
Everything else — 36 tasks across the five discipline-specific tracks. Each track agent receives its own `<discipline>.json` file specifying exactly which tasks and files it owns, the relevant target stack, and shared conventions to follow.
