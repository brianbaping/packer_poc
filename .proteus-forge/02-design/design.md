# Architecture Design — is-packer-poc Production

**Generated:** 2026-02-20
**Architecture Style:** Modular Monolith
**Target Stack:** Node.js 22 LTS, React 18, Express.js, Socket.IO, PostgreSQL 16, Redis, Vite 5, Docker, Kubernetes (AKS)

---

## Overview

The is-packer-poc is a warehouse packing management system providing real-time station monitoring, barcode-driven packing workflows, supervisor dashboards, and productivity analytics. The production architecture retains the modular monolith approach from the POC but hardens it for production quality: proper authentication with JWT sessions, Redis-backed station state for HA, persistent error reporting, structured logging, input validation on all boundaries, and a fully automated CI/CD pipeline with staging gates.

The system consists of a single deployable container running nginx (frontend static serving + reverse proxy) and a Node.js server (Express REST API + Socket.IO real-time layer). Two React SPAs (packer-app and supervisor-app) are built by Vite and served as static assets. PostgreSQL serves as the primary data store. Redis provides station state persistence, Socket.IO multi-pod broadcasting, caching, and shared rate limiting.

---

## Services / Modules

### Backend Services

#### 1. Server Bootstrap (`svc-server-bootstrap`)

- **Responsibility:** Application entry point orchestrating initialization of Express, Socket.IO, database connections, Redis, all services and repositories in correct dependency order, and graceful shutdown.
- **Features:** feat-001, feat-200
- **Interfaces:** None (internal orchestration)

#### 2. Middleware Pipeline (`svc-middleware-pipeline`)

- **Responsibility:** Express middleware stack: CORS (allowlisted origins), structured request logging with correlation IDs, body parsing (1MB limit), Helmet.js security headers, rate limiting, Zod validation factory, and centralized error handler.
- **Features:** feat-002
- **Key Change:** CORS restricted from `*` to configurable `CORS_ALLOWED_ORIGINS` environment variable.

#### 3. Authentication Service (`svc-authentication`)

- **Responsibility:** User login with bcrypt password verification, JWT access/refresh token generation, token refresh, and logout. Replaces POC username-only auth.
- **Features:** feat-005, feat-300
- **Interfaces:** `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`
- **Owned Entities:** RefreshTokens

#### 4. Authorization Middleware (`svc-authorization`)

- **Responsibility:** JWT verification on all protected routes. Role-based access control with three roles: packer, supervisor, admin.
- **Features:** feat-300
- **Interfaces:** Applied to `GET/POST/PUT/DELETE /api/*`

#### 5. Health Check Service (`svc-health-check`)

- **Responsibility:** Kubernetes-compatible health endpoints reporting database, Redis, and service status.
- **Features:** feat-004
- **Interfaces:** `GET /health`, `GET /health/ready`, `GET /health/live`

#### 6. User Management Service (`svc-user-management`)

- **Responsibility:** RESTful CRUD for users with role-based querying and Zod validation.
- **Features:** feat-006
- **Interfaces:** `GET/POST /api/users`, `PUT/DELETE /api/users/:userId`
- **Owned Entities:** Users

#### 7. Reports Service (`svc-reports`)

- **Responsibility:** Analytics endpoints for daily summaries, packer history, and date-range aggregations. All queries via repository layer.
- **Features:** feat-007, feat-008
- **Interfaces:** `GET /api/reports/daily-summary`, `GET /api/reports/packer-history`, `GET /api/reports/packers`, `GET /api/reports/date-range-summary`
- **Owned Entities:** WorkSessions, ActivitySnapshots (read)

#### 8. Logging Service (`svc-logging`)

- **Responsibility:** Frontend API call performance logging and activity log storage/retrieval with pagination.
- **Features:** feat-009, feat-010, feat-011
- **Interfaces:** `GET/POST /api/logs/api`, `GET/POST /api/logs/activity`
- **Owned Entities:** ApiLogs, ActivityLogs

#### 9. Error Reporting Service (`svc-error-reporting`)

- **Responsibility:** Persists frontend error reports to database (new ErrorReports table) and sends FCM notifications. Replaces POC console-only logging.
- **Features:** feat-012
- **Interfaces:** `POST /report-issue`
- **Owned Entities:** ErrorReports

#### 10. MES API Proxy Service (`svc-mes-proxy`)

- **Responsibility:** Proxy forwarding authenticated requests to external MES API with Bearer token injection, subscription key, timeout, retry with exponential backoff, and circuit breaker.
- **Features:** feat-014
- **Interfaces:** `ALL /api/services/*`
- **Key Change:** Azure AD tokens are no longer exposed to frontend. The `/api/azure-token` endpoint is removed; all external API calls route through the server-side proxy.

#### 11. Socket.IO Event Handler Service (`svc-socket-handlers`)

- **Responsibility:** Real-time WebSocket event handling: station registration, status updates, help requests, maintenance, out-of-work, supervisor messaging, disconnect/cleanup. All events validated with Zod.
- **Features:** feat-210, feat-220, feat-230, feat-240, feat-250, feat-260, feat-270, feat-280
- **Interfaces:** WebSocket at `/socket.io` with documented event contracts (register-station, station-status, request-help, clear-help, maintenance, out-of-work, supervisor-message, acknowledge-message, get-all-stations)
- **Key Change:** JWT authentication required on WebSocket connection handshake.

#### 12. Station State Service (`svc-station-state`)

- **Responsibility:** Redis-backed station state manager replacing in-memory Map. Provides get/set/delete/getAll/findByUsername with 24h TTL. Falls back to in-memory Map for local dev.
- **Features:** feat-250
- **Redis Keys:** `station:{stationId}` (Hash), `stations:active` (Set)

#### 13. Session Lifecycle Service (`svc-session`)

- **Responsibility:** Work session start, close with time tracking calculations, snapshot saving, unclosed session cleanup on restart.
- **Features:** feat-310
- **Owned Entities:** WorkSessions, ActivitySnapshots, StatusLogs

#### 14. Time Tracking Service (`svc-time-tracking`)

- **Responsibility:** Calculates session time breakdowns (active, maintenance, out-of-work) from status log transitions.
- **Features:** feat-320
- **Owned Entities:** StatusLogs (read)

#### 15. Notification Service (`svc-notification`)

- **Responsibility:** Firebase Cloud Messaging with retry/exponential backoff, dead letter persistence, data-driven templates.
- **Features:** feat-400, feat-410
- **Key Change:** FCM project ID from `FCM_PROJECT_ID` env var (was hardcoded).

#### 16. Rate Limiting Service (`svc-rate-limiting`)

- **Responsibility:** Redis-backed rate limiting sharing counters across pods. Tiers: auth (5/15min), user creation (10/hr), token refresh (10/15min), error reporting (20/15min), general API (100/15min).
- **Features:** feat-003

#### 17. Configuration Service (`svc-app-configuration`)

- **Responsibility:** Azure App Configuration as primary, environment variables as fallback. Extended with Azure Key Vault for secrets.
- **Features:** feat-015

#### 18. Security Audit Service (`svc-audit-logging`)

- **Responsibility:** Records security events (login success/failure, auth denials, rate limiting, user management) to SecurityAuditLog table. 90-day retention.
- **Features:** feat-300, feat-003
- **Interfaces:** `GET /api/audit-logs`
- **Owned Entities:** SecurityAuditLog

### Frontend Services

#### 19. Packer Station Application (`svc-packer-app`)

- **Responsibility:** React SPA for packer workstations — barcode scanning, picklist management, box management, help requests, activity logging.
- **Features:** feat-500, feat-510, feat-520, feat-530, feat-540, feat-550, feat-560
- **Technology:** React 18 + Vite 5
- **Served At:** `/`
- **Key Changes:** Error boundaries, lazy-loaded modals, WebSocket context provider, useReducer for box management state.

#### 20. Supervisor Dashboard Application (`svc-supervisor-app`)

- **Responsibility:** React SPA for supervisors — real-time station monitoring, help management, messaging, user management, staffing calculator.
- **Features:** feat-600, feat-610, feat-620, feat-630, feat-640
- **Technology:** React 18 + Vite 5 + Recharts
- **Served At:** `/supervisor/`
- **Key Changes:** Replace DOM-manipulation toasts with shared useToast hook, memoized StationCard, error boundaries.

#### 21. Shared Frontend Library (`svc-shared-lib`)

- **Responsibility:** Internal `@packing/shared` package providing API client with retry, auth token management, WebSocket client factory, event constants, error boundary, error reporter, React hooks and contexts, shared utilities.
- **Features:** feat-700, feat-710, feat-720, feat-730, feat-740, feat-750, feat-760, feat-770
- **Key Changes:** Centralized endpoint definitions, documented WebSocket event contracts, batched error reporting to backend DB, deduplication of getItemKey and formatDateTime utilities.

### Data Services

#### 22. Database Service (`svc-database`)

- **Responsibility:** PostgreSQL-only connection management with pooling (max 20), retry with exponential backoff, transaction support, health checks.
- **Features:** feat-100
- **Key Change:** Drop SQLite and Azure SQL/MSSQL support. Native `$n` parameterized queries.

#### 23. User Repository (`svc-user-repository`)

- **Responsibility:** User CRUD, role-based filtering via PostgreSQL array queries, soft-delete via is_active flag, Redis cache-aside.
- **Features:** feat-110
- **Owned Entities:** users

#### 24. Session Repository (`svc-session-repository`)

- **Responsibility:** Work session lifecycle management — create, close, date range queries, today's stats aggregation.
- **Features:** feat-120
- **Owned Entities:** work_sessions

#### 25. Activity Repository (`svc-activity-repository`)

- **Responsibility:** Unified data access for activity logs, API logs, status logs. Partitioned tables with cursor-based pagination.
- **Features:** feat-130, feat-160
- **Owned Entities:** activity_logs, api_logs, status_logs

#### 26. Snapshot Repository (`svc-snapshot-repository`)

- **Responsibility:** Activity snapshot CRUD with retention cleanup.
- **Features:** feat-140
- **Owned Entities:** activity_snapshots

#### 27. Migration Runner (`svc-migration-runner`)

- **Responsibility:** Database migrations via node-pg-migrate. Runs on startup before HTTP server.
- **Features:** feat-890

#### 28. Data Retention Manager (`svc-retention-manager`)

- **Responsibility:** Scheduled retention: drop old partitions (api_logs, activity_logs at 90 days), batch-delete old snapshots/status_logs, archive to Azure Blob Storage as Parquet.
- **Features:** feat-150

### Infrastructure Services

#### 29. Multi-Stage Docker Build (`svc-docker-build`)

- **Responsibility:** Three-stage build: dependency installer (cached), frontend builder (Vite), production image (node:22-alpine + nginx + supervisord). Non-root user, Trivy scanning, OCI labels.
- **Features:** feat-800, feat-810

#### 30. Nginx Reverse Proxy (`svc-nginx`)

- **Responsibility:** Static asset serving with caching headers, API/auth/health proxying to Node.js, WebSocket proxy with 24h timeout, security headers, gzip compression.
- **Features:** feat-820
- **Key Change:** Externalized config file (not inline echo), security headers, compression, proper cache-control.

#### 31. Kubernetes Deployment (`svc-k8s-base`, `svc-k8s-overlays`)

- **Responsibility:** Kustomize base with hardened deployment (non-root, rolling update maxUnavailable:0, topology spread), PDB, NetworkPolicy. Three overlays: dev (1 replica), staging (2 replicas, new), prod (3 replicas with HPA 3-8).
- **Features:** feat-830, feat-840, feat-850

#### 32. CI/CD Pipeline (`svc-cicd`)

- **Responsibility:** Four GitHub Actions workflows: CI (lint, test, coverage, Docker build, Trivy), deploy-dev (main push), deploy-staging (manual/rc tag with E2E + approval gate), deploy-prod (semver tag with rollback). ACR instead of Docker Hub.
- **Features:** feat-860

#### 33. Test Automation (`svc-test-automation`)

- **Responsibility:** Test pyramid with enforced coverage thresholds (70% lines), re-enabled Playwright E2E, security scanning (Trivy + npm audit), k6 performance tests on staging.
- **Features:** feat-870

#### 34. Observability Stack (`svc-observability`)

- **Responsibility:** Structured JSON logging via pino with correlation IDs, Prometheus metrics endpoint (/metrics), OpenTelemetry tracing, alerting rules.
- **Features:** feat-830, feat-860

#### 35. Redis Infrastructure (`svc-redis`)

- **Responsibility:** Azure Cache for Redis providing station state persistence, Socket.IO Redis adapter, session cache, rate limit counters. Prod: Standard C1 (1GB replicated, TLS). Dev: Basic C0.
- **Features:** feat-830, feat-840, feat-850

---

## Data Architecture

### Target Database

**PostgreSQL 16** on Azure Database for PostgreSQL Flexible Server. The POC's multi-database abstraction (SQLite/PostgreSQL/Azure SQL) is eliminated for production — single PostgreSQL target with native parameterized queries.

### Schema Design

All tables use the `packer` schema (not `public`) for namespace isolation. UUID primary keys via `gen_random_uuid()`. All timestamps use `TIMESTAMPTZ`.

**Core Entities:**

| Entity                      | Key Changes from POC                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `packer.users`              | UUID PK, `password_hash` (bcrypt), `roles` as VARCHAR(50)[] array (not CSV text), `is_active` for soft-delete, GIN index on roles |
| `packer.work_sessions`      | UUID PK, FK to users ON DELETE RESTRICT, NUMERIC(10,2) for minutes, composite index on (packer_name, login_time)                  |
| `packer.activity_snapshots` | UUID PK, `captured_at` replaces `timestamp` (reserved word), FK CASCADE from work_sessions                                        |
| `packer.status_logs`        | UUID PK, `logged_at` replaces `timestamp`, composite index on (session_id, logged_at ASC) for time tracking                       |
| `packer.api_logs`           | **Partitioned by month** on `logged_at`, JSONB for request/response payloads, BRIN index on timestamp                             |
| `packer.activity_logs`      | **Partitioned by month** on `logged_at`, JSONB for data column, BRIN index on timestamp                                           |
| `packer.user_settings`      | UUID PK, JSONB for setting_value, unique constraint on (user_id, setting_key)                                                     |

**New Entities:**

| Entity                      | Purpose                                                            |
| --------------------------- | ------------------------------------------------------------------ |
| `packer.error_reports`      | Persisted frontend error reports (replacing console-only logging)  |
| `packer.refresh_tokens`     | JWT refresh tokens tied to user + workstation                      |
| `packer.security_audit_log` | Security event audit trail (login, auth failures, user management) |

### Connection Management

- Pool: max 20, min 2, idle timeout 30s, connection timeout 5s, statement timeout 30s
- Transaction support via `withTransaction(fn)` pattern
- Retry: exponential backoff (1s-30s cap), 10 attempts on startup

### Migration Strategy

**node-pg-migrate** runs on application startup. 11 migration files covering schema creation, all tables, indexes, triggers, and seed data. Replaces POC shell scripts (init.sh, setup-postgresql.sh).

### Data Retention

| Data               | Hot (Online) | Warm (Archive) | Cold (Delete)       |
| ------------------ | ------------ | -------------- | ------------------- |
| Users              | Indefinite   | N/A            | Never (soft-delete) |
| Work Sessions      | 90 days      | 1 year         | After 1 year        |
| Activity Snapshots | 30 days      | 90 days        | After 90 days       |
| Status Logs        | 90 days      | 1 year         | After 1 year        |
| API Logs           | 30 days      | 90 days        | After 90 days       |
| Activity Logs      | 30 days      | 90 days        | After 90 days       |

Partitioned tables use `DROP TABLE` for instant retention. Non-partitioned tables use batched DELETE. Warm archive exports to Azure Blob Storage as Parquet. Retention jobs via `pg_cron`.

### Caching Strategy

Redis cache-aside at repository level:

- User entities: 5 min TTL, invalidate on mutation
- Daily report summaries: 5 min TTL
- Station state: real-time (0 TTL), primary Redis store
- Azure AD tokens: shared across pods, TTL matches token expiry minus 5-min buffer

### Pagination

Cursor-based (keyset) pagination for all log tables. OFFSET pagination only for small datasets (users, reports). O(1) performance regardless of page depth.

---

## Security Architecture

### Authentication

- **Mechanism:** bcrypt password hashing (cost factor 12) + JWT access/refresh tokens
- **Access Token:** 15-minute TTL, HS256 signed, claims: sub, username, roles, workstationId
- **Refresh Token:** 8-hour TTL (shift-aligned), stored in database, HttpOnly Secure SameSite=Strict cookie
- **Password Policy:** Minimum 6 characters (pragmatic for warehouse workers with gloves)
- **Login Flow:** `POST /auth/login` → bcrypt verify → issue JWT pair → return access token in body, refresh in cookie

### Authorization

- **Model:** RBAC with three roles: packer, supervisor, admin
- **Middleware:** `authenticate()` (JWT verify) + `authorize(...roles)` (role check)
- **WebSocket Auth:** JWT verified on Socket.IO connection handshake via `socket.handshake.auth.token`. Event-level checks for supervisor-only operations.

### CORS Policy

Configurable origin allowlist via `CORS_ALLOWED_ORIGINS` env var. Replaces POC's permissive `*`. Applied to both Express HTTP and Socket.IO.

### Secrets Management

Tiered: Azure Key Vault with Managed Identity (prod) → Kubernetes Secrets (staging) → Environment variables (dev). JWT signing key, Azure AD client secret, database credentials, Firebase service account all in Key Vault. FCM project ID moved from hardcoded to `FCM_PROJECT_ID` env var.

### Input Validation

Zod schemas on all REST endpoints and WebSocket event payloads. Validation middleware returns structured 400 errors with field-level details.

### Security Headers

Helmet.js: CSP (self + inline styles + WebSocket), HSTS (1 year), X-Frame-Options DENY, X-Content-Type-Options nosniff.

### Rate Limiting

Redis-backed (`rate-limit-redis`) sharing counters across pods: auth 5/15min, user creation 10/hr, token refresh 10/15min, error reporting 20/15min, general API 100/15min.

### Audit Logging

Dedicated SecurityAuditLog table capturing: login success/failure, authorization denials, rate limit hits, user CRUD, WebSocket auth events. 90-day retention.

---

## Frontend Architecture

### Structure

npm workspaces monorepo with three packages: `@packing/shared`, `packer-app`, `supervisor-app`.

### Component Architecture

Both apps use flat composition pattern with custom hooks for each domain concern. Production adds:

- **Error boundaries:** Three-tier (app root, content sections, modals) for graceful degradation
- **Context providers:** WebSocketProvider (single connection per app), NotificationProvider (eliminates toast prop drilling), AuthContext (enhanced with roles and token refresh)
- **Lazy loading:** Modal components via React.lazy with Suspense fallback
- **Performance:** React.memo for StationCard, useMemo for computed values, useReducer for complex box management state

### State Management

React Context + custom hooks with useReducer for complex state. No external state library needed.

**Packer Hooks:** usePackerSession, usePicklistManagement, useBoxManagement (useReducer), useItemScanning
**Supervisor Hooks:** useSupervisorSession, useStationMonitoring, useSupervisorSettings, useUserManagement, useStaffingCalculator

### API Client

Enhanced `loggedFetch` with: retry/exponential backoff for 5xx/network errors, AbortController timeout (30s default), centralized endpoint definitions, auth token injection interceptor, 401 auto-refresh.

### WebSocket Client

Single WebSocketProvider context per app with auto-reconnect (infinite attempts), auto re-registration on reconnect, visual connection status indicator.

### Error Reporting

Structured error reports batched (max 5 per 10s) and sent to backend for database persistence. Addresses the POC known issue.

### Build

Vite with manual chunks (vendor, socket.io-client, recharts), source maps enabled. Packer-app served at `/`, supervisor-app at `/supervisor/`.

---

## Infrastructure

### Docker

Three-stage build: dependency installer (cached), frontend builder (Vite), production image (node:22-alpine + nginx + supervisord). Non-root user, npm cache mounts, OCI labels, Trivy scanning. Target < 200MB.

### Kubernetes

Kustomize with base + three overlays (dev, staging, prod). Three-probe health checks (startup, liveness, readiness). PodDisruptionBudget, NetworkPolicy, topology spread constraints. Prod: HPA 3-8 replicas scaling on CPU/memory. Rolling updates with maxUnavailable:0.

| Property | Dev       | Staging   | Prod         |
| -------- | --------- | --------- | ------------ |
| Replicas | 1         | 2         | 3 (HPA: 3-8) |
| CPU      | 100m/500m | 200m/500m | 200m/1000m   |
| Memory   | 256Mi/1Gi | 512Mi/1Gi | 512Mi/2Gi    |
| PDB      | No        | min 1     | min 2        |
| HPA      | No        | No        | Yes          |

### CI/CD

Four GitHub Actions workflows:

1. **ci.yml** — Every PR: lint, test, coverage threshold (70%), Docker build validation, Trivy scan
2. **deploy-dev.yml** — Push to main: build+push to ACR, deploy to AKS dev
3. **deploy-staging.yml** — RC tags: promote image, deploy staging, E2E + load tests, approval gate
4. **deploy-prod.yml** — Semver tags: rolling deploy to prod, automated rollback on health failure

### Observability

- **Logging:** pino structured JSON with correlation IDs, configurable log levels
- **Metrics:** Prometheus endpoint (`/metrics`) via prom-client — HTTP, WebSocket, station, packing, and DB query metrics
- **Tracing:** OpenTelemetry auto-instrumentation for Express, HTTP, database
- **Alerting:** Pod restarts, error rate, WebSocket drops, latency thresholds

### Redis

Azure Cache for Redis: station state persistence, Socket.IO adapter (multi-pod broadcasting), session cache, rate limit counters, Azure AD token cache. Prod: Standard C1 (1GB replicated, TLS). Dev: Basic C0.

### Database Backup

Azure PostgreSQL automatic backups: 7-day PITR, geo-redundant storage. RPO: 5 minutes, RTO: 1 hour.

---

## Migration Notes

Priority-ordered list of POC issues and rework items:

| #   | Item                                                                                                   | Severity | Area           |
| --- | ------------------------------------------------------------------------------------------------------ | -------- | -------------- |
| 1   | **CORS allows all origins** — Restrict to configurable allowlist via `CORS_ALLOWED_ORIGINS`            | Medium   | Security       |
| 2   | **Station state in-memory** — Migrate to Redis-backed StationStateService with in-memory fallback      | Low      | Backend        |
| 3   | **Error reports not persisted** — Create ErrorReports table and ErrorReportService                     | Medium   | Backend/Data   |
| 4   | **No authentication/authorization** — Add bcrypt passwords, JWT sessions, RBAC middleware              | High     | Security       |
| 5   | **WebSocket unauthenticated** — Add JWT verification on Socket.IO handshake                            | Medium   | Security       |
| 6   | **FCM project ID hardcoded** — Move to `FCM_PROJECT_ID` environment variable                           | Low      | Configuration  |
| 7   | **No data retention policy** — Implement tiered retention with partition drops and scheduled cleanup   | Low      | Data           |
| 8   | **Test coverage gaps** — Add edge cases for time tracking, enforce 70% coverage threshold              | Medium   | Testing        |
| 9   | **WebSocket events undocumented** — Define event constants with JSDoc payload shapes in shared package | Low      | Documentation  |
| 10  | **Multi-database abstraction** — Drop SQLite and MSSQL, target PostgreSQL only                         | N/A      | Data           |
| 11  | **No input validation** — Add Zod schemas on all REST and WebSocket boundaries                         | Medium   | Security       |
| 12  | **Console.log logging** — Replace with pino structured JSON logging                                    | Low      | Observability  |
| 13  | **No staging environment** — Add staging Kustomize overlay with approval gate                          | Medium   | Infrastructure |
| 14  | **Inline nginx config** — Externalize to proper config file                                            | Low      | Infrastructure |
| 15  | **Docker Hub registry** — Migrate to Azure Container Registry                                          | Low      | Infrastructure |
