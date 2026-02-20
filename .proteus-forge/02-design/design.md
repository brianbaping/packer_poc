# Architecture Design — IS Packer

**Generated:** 2026-02-20
**Architecture Style:** Modular Monolith
**Target Stack:** Node.js 24 / Express.js / React 18 / Socket.IO / Azure SQL / Redis / Kubernetes (AKS)

---

## Overview

The IS Packer production system is a real-time warehouse packing management platform deployed on Azure Kubernetes Service (AKS). It serves two React single-page applications — a **Packer Workstation App** for barcode scanning, item packing, and box management, and a **Supervisor Dashboard App** for real-time station monitoring, messaging, staffing, and user management — backed by a Node.js/Express.js API with Socket.IO for real-time WebSocket communication.

The architecture follows a **modular monolith** pattern: a single deployable container housing both frontend SPAs (served by Nginx) and the backend API (Node.js), managed by supervisord. The backend is internally structured with clear layered separation (routes → services → repositories) and a multi-database abstraction layer supporting SQLite (development), PostgreSQL (staging), and Azure SQL (production).

The production transformation addresses 16 known issues from the POC inspection, including **3 CRITICAL** security deficiencies (unauthenticated API endpoints, unguarded WebSocket events, unused RBAC), **3 HIGH** issues (no password verification, wildcard CORS, plaintext credentials), and several MEDIUM/LOW issues (in-memory state loss, O(n²) broadcast scaling, no retry/circuit breaker for external APIs).

---

## Services / Modules

### Backend Services

#### Authentication Service (`svc-auth`)
Handles credential-based user login with bcrypt password verification, JWT access/refresh token issuance, token refresh, and logout with token revocation. Replaces the POC's username-only authentication.

- **Endpoints:** `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/change-password`
- **Features:** feat-001, feat-200, feat-211

#### User Management Service (`svc-users`)
CRUD operations for users with role management. All endpoints require JWT authentication and appropriate roles (system_admin for mutations, supervisor for reads). Soft-delete via `is_active` flag preserves historical data.

- **Endpoints:** `GET/POST /api/users`, `GET/PUT/DELETE /api/users/:userId`
- **Entities:** users, roles, user_roles
- **Features:** feat-201, feat-202, feat-305

#### Work Session Service (`svc-session`)
Manages packer work session lifecycle including creation on station registration, time tracking with status-based minute calculations (active, maintenance, out-of-work), snapshot persistence at configurable intervals, and session closure on disconnect.

- **Entities:** work_sessions, activity_snapshots
- **Features:** feat-002, feat-306, feat-307, feat-108

#### Station State Service (`svc-station-state`)
Manages real-time station state with in-memory Map as hot cache, write-through to Redis for persistence, and recovery on server restart. Implements TTL-based idle station cleanup (default 8 hours) to prevent unbounded memory growth.

- **Features:** feat-003, feat-100, feat-101, feat-106

#### WebSocket Handler Service (`svc-websocket`)
Socket.IO event handlers split into 5 focused modules by domain: station registration/status, help requests, supervisor messaging, maintenance/out-of-work status, and queries. All events guarded by JWT authentication at handshake and per-event role validation. Room-based broadcasting replaces the POC's O(n²) `io.emit()`.

- **Events (Client→Server):** register-station, station-status, request-help, clear-help, maintenance, out-of-work, supervisor-message, acknowledge-message, get-all-stations, get-all-sessions
- **Events (Server→Client):** station-update, help-request, supervisor-message, login-blocked, error
- **Features:** feat-003, feat-004, feat-100–feat-109, feat-205

#### Reports & Analytics Service (`svc-reports`)
REST API for analytics: daily summaries, packer history, date range analysis, and packer list with productivity metrics. Requires supervisor or system_admin role.

- **Endpoints:** `GET /api/reports/daily-summary`, `GET /api/reports/packer-history`, `GET /api/reports/packers`, `GET /api/reports/date-range-summary`
- **Features:** feat-006

#### Activity & API Logging Service (`svc-logs`)
Three-tier logging system for activity logs, API logs, and status logs with flexible querying, filtering, and pagination.

- **Endpoints:** `GET/POST /api/logs/api`, `GET/POST /api/logs/activity`
- **Entities:** activity_logs, api_logs, status_logs
- **Features:** feat-005, feat-308

#### External API Proxy Service (`svc-proxy`)
HTTPS proxy for forwarding requests to Azure-protected MES/manufacturing APIs. Manages Azure AD token authentication server-side with retry logic (3 attempts, exponential backoff), circuit breaker (5 failures in 60s, 30s reset), and 30-second request timeouts. Includes error reporting endpoint with optional FCM notifications.

- **Endpoints:** `ALL /api/services/*`, `POST /report-issue`
- **Features:** feat-010, feat-804, feat-805, feat-806, feat-007

#### Azure AD Token Service (`svc-azure-ad-token`)
OAuth 2.0 client credentials flow for Azure AD with token caching (5-minute expiry buffer), retry with exponential backoff, and circuit breaker.

- **Features:** feat-009, feat-802, feat-803

#### Firebase Cloud Messaging Service (`svc-fcm`)
FCM push notification delivery via Google OAuth 2.0 with JWT RS256 authentication. Supports both topic and device token targets. Project ID moved from hardcoded value to environment variable.

- **Features:** feat-008, feat-800, feat-801, feat-204

#### Health Check Service (`svc-health`)
Kubernetes-compatible health endpoints with dependency status checks. No authentication required.

- **Endpoints:** `GET /health` (comprehensive), `GET /health/ready` (database check), `GET /health/live` (process liveness)
- **Features:** feat-011, feat-608, feat-809

#### Middleware Pipeline (`svc-middleware`)
Express middleware stack in order: request-id injection → structured request logging → Helmet.js security headers → CORS with origin allowlist → JSON body parsing → per-route rate limiting → JWT authentication → RBAC authorization → zod request validation → route handler → centralized error handling with message sanitization.

- **Features:** feat-015, feat-016, feat-206, feat-207, feat-209, feat-210

#### User Settings Service (`svc-settings`)
REST endpoints for reading and updating per-user settings (display preferences, logging config, notification toggles).

- **Endpoints:** `GET/PUT /api/settings/:userId`
- **Features:** feat-503

#### Configuration Service (`svc-config`)
Azure App Configuration integration with environment variable fallback and periodic refresh (every 5 minutes).

- **Features:** feat-014, feat-808

### Frontend Services

#### Packer Workstation Application (`svc-packer-app`)
React 18 TypeScript SPA for packer workstations. Handles barcode scanning (picklist, tote, package, serial number), dual input management with focus trapping, picklist loading via external MES API, item packing with quantity prompts, box management (open/close/unpack), multi-label printing, help requests, supervisor message receiving, activity logging with filtering/pagination/CSV export, and comprehensive settings management. Served at root path `/`.

- **Component hierarchy:** App → LoginScreen | PauseOverlay | MainLayout (Sidebar + MainContent) | ModalHost (12 modals) | ToastContainer | ErrorBoundary
- **Key hooks:** usePackerSession, usePicklistManagement, useBoxManagement, useItemScanning, useActivityLog, useModalManager
- **Features:** feat-111, feat-400–feat-449

#### Supervisor Dashboard Application (`svc-supervisor-app`)
React 18 TypeScript SPA for supervisor dashboards. Provides real-time station monitoring with color-coded performance metrics, supervisor-to-packer messaging, help request management, staffing capacity calculator, user CRUD management, configurable settings with API sync, countdown timer, and aggregated statistics. Served at `/supervisor/` path.

- **Component hierarchy:** App → LoginScreen | MainLayout (Sidebar + Dashboard (StationGrid → StationCard)) | ModalHost (5 modals) | ToastContainer | ErrorBoundary
- **Key hooks:** useSupervisorSession, useStationMonitoring, useSupervisorSettings, useUserManagement, useStaffingCalculator, useModalManager
- **Features:** feat-112, feat-500–feat-515

#### Shared Frontend Library (`svc-shared-library`)
Shared npm workspace package exporting reusable hooks (useWebSocket, useAuth, useToast, useLocalStorage, useFocusTrap, useOnlineStatus), API client with interceptors and retry logic, WebSocket client factory with JWT authentication, TypeScript type definitions for all API contracts and WebSocket events, React contexts (AuthContext, ToastContext), shared UI components (ErrorBoundary, Modal, ToastContainer, LoadingSpinner), and utility functions (formatters, validators, barcode detection).

- **Features:** feat-110, feat-704, feat-705, feat-706

---

## Data Architecture

### Schema Design

The production schema consists of 11 tables organized into three domains:

**Identity Domain:**
- `users` — User identity with bcrypt password hash, soft-delete via `is_active` flag
- `roles` — Role definitions (packer, supervisor, system_admin)
- `user_roles` — Many-to-many join table (replaces POC's comma-separated roles column)
- `user_settings` — Key-value per-user preferences

**Operations Domain:**
- `work_sessions` — Packer session lifecycle with time breakdowns
- `activity_snapshots` — Periodic station metric snapshots (5-minute intervals)
- `status_logs` — Station status transitions for time-tracking calculations

**Observability Domain:**
- `activity_logs` — User-facing activity records (item scans, button clicks)
- `api_logs` — External API call audit trail
- `audit_logs` — Security event audit trail (NEW)
- `schema_migrations` — Migration version tracking (NEW)

**Key Schema Changes from POC:**
- All tables renamed from `PackerAppXXX` to `snake_case`. Schema registry toggle removed.
- Roles normalized from CSV string to proper join table (`roles` + `user_roles`).
- `password_hash` column added to `users` (VARCHAR 255 for bcrypt).
- `is_active` flag added to `users` for soft-delete (replaces hard-delete with CASCADE).
- Denormalized `packer_name` dropped from `work_sessions` (JOIN to `users` instead).
- All `timestamp` columns renamed to semantic names (`captured_at`, `occurred_at`) and converted to TIMESTAMPTZ.
- JSONB type for structured data columns where supported.

### Database Abstraction Layer

Refactored from a monolithic `db-wrapper.js` into composable classes:
- **DatabaseManager** — Central facade exposing `exec()`, `query()`, `prepare()` with unified async API
- **ConnectionProvider** — Per-engine implementations (PostgresConnectionProvider, AzureSqlConnectionProvider, SqliteConnectionProvider) with connection pooling (min 2, max 20)
- **QueryBuilder** — Handles placeholder conversion (`?` → `$1` for PostgreSQL, `?` → `@p1` for Azure SQL)
- **MigrationRunner** — Versioned SQL migrations with UP/DOWN sections and checksum verification

### Caching Strategy

Redis (Azure Cache for Redis in production) provides sub-millisecond reads for hot data:
- Station state: Write-through caching with no expiry, TTL-based cleanup for idle stations (4 hours)
- User/role lookups: 300s TTL, invalidated on mutation
- User settings: 600s TTL, invalidated on change
- Today stats: 60s TTL for near-real-time accuracy
- Active sessions: 30s TTL, invalidated on session open/close

Graceful degradation: If Redis is unavailable, the system falls back to direct database queries.

### Data Retention

Three-tier retention strategy replacing the POC's 30-day hard-delete:
- **Hot (0-30 days):** Primary tables, full fidelity
- **Warm (30-365 days):** Archive tables (`_archive` suffix) in same database
- **Cold (365+ days):** Azure Blob Storage export as Parquet files

Archival runs daily via scheduled job (2 AM) with configurable batch size (1000 rows).

### Connection Management

Production connection pools: min 2, max 20, 30s idle timeout, exponential backoff retry (1s/2s/4s/8s/16s), keepAlive pings to prevent Azure SQL idle disconnection. Pool metrics exposed via health check endpoint.

---

## Security Architecture

### Authentication

**JWT-based authentication** replaces the POC's username-only lookup:
- Login requires username + password (bcrypt cost factor 12)
- Issues short-lived access token (15 min) + long-lived refresh token (7 days)
- Access token stored in memory (React state); refresh token in httpOnly Secure SameSite=Strict cookie
- Automatic token refresh on 401 response
- Account lockout after 5 failed attempts (15-minute lock)

**Token signing:** HS256 with JWT_SECRET from K8s Secrets (RS256 upgrade path for multi-service deployments).

### Authorization

**RBAC middleware** enforced on all REST endpoints and WebSocket events:
- `packer` — Station operations, own data access, help requests
- `supervisor` — All packer permissions + all station monitoring, messaging, user management (packers), reports
- `system_admin` — All supervisor permissions + all user management, configuration

Roles stored in normalized `roles` + `user_roles` join tables (replacing CSV column).

### WebSocket Security

**Socket.IO handshake authentication:**
- JWT token passed in `socket.handshake.auth.token`
- `io.use()` middleware verifies JWT before connection is accepted
- `socket.user` populated with decoded claims for per-event authorization
- Per-event role checks via `socketRequireRole()` helper

### CORS Policy

Environment-specific allowed origins via `CORS_ALLOWED_ORIGINS` environment variable. Applied to both Express and Socket.IO. Replaces POC's wildcard `*`.

### Secrets Management

**Phase 1:** Kubernetes Secrets for all credentials (JWT_SECRET, DB_PASSWORD, AZURE_CLIENT_SECRET, FCM_SERVICE_ACCOUNT_JSON).
**Phase 2:** Azure Key Vault CSI Driver for centralized management, audit logging, and rotation. Firebase service account key stored in Key Vault, mounted as volume (eliminates plaintext JSON file).

### Input Validation

**zod** schema validation on all REST endpoints and WebSocket event payloads. Middleware validates body, query, and params. Returns structured 400 errors with field-level details.

### Security Headers

Helmet.js middleware providing Content-Security-Policy, Strict-Transport-Security (HSTS), X-Content-Type-Options, X-Frame-Options, Referrer-Policy.

### Rate Limiting

Enhanced rate limiting across all endpoints:
- `POST /auth/login`: 5/15min (IP + username composite key)
- `POST /api/users`: 10/1hr
- `GET /api/reports/*`: 30/15min
- `ALL /api/services/*`: 60/15min
- Global API: 200/15min
- WebSocket per-socket: `station-status` 60/min, `request-help` 5/15min

Redis-backed rate limiting for multi-replica deployments.

### Audit Logging

Security audit trail recording login, logout, failed auth, user CRUD, role changes, password changes, account locks, and WebSocket auth failures. Stored in `audit_logs` table with IP address, user agent, and structured details.

### Error Sanitization

Custom error classes with separate server-log and client-facing messages. 500-level errors always return generic message. Request IDs included in all error responses for support correlation.

---

## Frontend Architecture

### TypeScript Migration

Full migration from JSX/JS to TSX/TS with strict mode. Shared types package defines all API contracts, WebSocket event payloads, entity models, and hook return types. Migration order: shared → packer-app → supervisor-app.

### Component Architecture

Both apps use a consistent pattern: App → LoginScreen | MainLayout | ModalHost | ToastContainer | ErrorBoundary. The centralized `ModalHost` with `useModalManager` hook (useReducer-based) replaces the POC's 12+ boolean modal state variables.

### State Management

React hooks + Context (no Redux/Zustand). Custom hooks with dependency injection for each domain concern. Two shared contexts: AuthContext (JWT state, login/logout) and ToastContext (unified notification system for both apps).

### WebSocket Integration

Shared `useWebSocket` hook manages Socket.IO lifecycle with JWT authentication via `socket.auth`, typed event names via enums, reconnection with exponential backoff, and heartbeat monitoring. Per-app hooks (`usePackerSession`, `useStationMonitoring`) build domain-specific logic on top.

### API Client

Custom `ApiClient` class with request/response interceptors for auth (Bearer token), logging, error transformation (typed `ApiError`), and retry with exponential backoff (3 retries for 5xx). Replaces POC's `loggedFetch` wrapper.

### Error Boundaries

Three-tier hierarchy: App-level (catastrophic), Content-level (main area crashes, sidebar survives), Component-level (individual StationCard in supervisor). Errors logged to backend via `POST /report-issue`.

### Build Tooling

Vite with manual chunk splitting (vendor, socket.io, recharts). Shared library uses source-level imports via npm workspaces (no separate build step). Both apps produce source maps for production debugging.

### Testing Strategy

| Package | Current | Target |
|---------|---------|--------|
| shared | ~60% | 90%+ |
| packer-app | ~50% | 80%+ |
| supervisor-app | **0%** | 80%+ |

Supervisor-app test plan prioritized: hooks → StationCard → Dashboard → modals → staffing calculator → settings.

---

## Infrastructure

### Containerization

Multi-stage Docker build: frontend-builder (Vite) + production (Nginx + Node.js + Alpine). Non-root execution via dedicated `appuser`. Proper `nginx.conf` file (replacing inline echo commands). Gzip compression, cache headers for hashed assets, WebSocket proxy timeouts (3600s), security headers. OCI labels with commit SHA.

### Kubernetes Deployment

Kustomize base + overlays (localdev/dev/prod):
- **Probes:** Startup probe (up to 155s), readiness probe (`/health/ready`, database check), liveness probe (`/health/live`)
- **HPA (prod):** 3-8 replicas, CPU 70% / memory 80% targets, 5-minute scale-down stabilization
- **PDB:** minAvailable: 1
- **Network Policy:** Ingress on port 3001, egress to HTTPS (443), Azure SQL (1433), DNS (53)
- **Session affinity:** ClientIP with 3-hour timeout for Socket.IO sticky sessions
- **Deployment strategy:** RollingUpdate, maxSurge: 1, maxUnavailable: 0, revision history: 5

### CI/CD Pipeline

GitHub Actions: Lint/TypeCheck → Unit/Integration Tests → Security Scan (npm audit) → Docker Build & Push (Buildx with layer caching) → Image Scan (Trivy, fail on HIGH/CRITICAL) → Deploy to AKS (Kustomize) → Health & Smoke Tests → E2E Tests (optional).

Automatic rollback on health check failure via `kubectl rollout undo`. GitHub Environments with required approval for prod.

### Observability

- **Logging:** Pino structured JSON logs with correlation IDs to stdout
- **Metrics:** prom-client Prometheus-format `/metrics` endpoint (HTTP requests, WebSocket connections, DB queries, packer sessions)
- **Tracing:** X-Request-ID propagation through all log entries and WebSocket events
- **Alerts:** High error rate (5xx > 5%), pod crash looping, high latency (P95 > 2s), WebSocket disconnects, database unhealthy, high memory usage, HPA at max

### Test Infrastructure

- **Unit/Integration:** Vitest 4.x with v8 coverage, happy-dom
- **Component:** React Testing Library + @testing-library/user-event
- **E2E:** Playwright 1.57 with Page Object Model pattern — re-enabled in CI with SQLite database initialization
- **Coverage gates:** 80% backend, 70% frontend (CI enforcement)

---

## Migration Notes

### Priority 1 — CRITICAL (Must-Do Before Production)
1. Implement JWT authentication middleware on all REST endpoints
2. Implement RBAC middleware with per-endpoint role enforcement
3. Add WebSocket handshake JWT authentication via Socket.IO middleware
4. Add per-event role authorization to all WebSocket handlers

### Priority 2 — HIGH (Must-Do Before Production)
5. Add password-based authentication (bcrypt hashing, password verification)
6. Replace CORS wildcard with environment-specific allowed origins
7. Migrate secrets from plaintext files/env vars to K8s Secrets / Azure Key Vault
8. Normalize roles to proper join table (eliminate CSV column)

### Priority 3 — MEDIUM (Should-Do Before Production)
9. Add station state persistence via Redis (fix restart data loss)
10. Implement room-based WebSocket broadcasting (fix O(n²) scaling)
11. Add input validation schemas (zod) for all endpoints and events
12. Add Helmet.js security headers
13. Sanitize error responses (stop leaking system details)
14. Add structured JSON logging (pino) replacing console.log
15. Migrate from JSX to TypeScript
16. Add supervisor-app test suite (0% → 80%)
17. Re-enable E2E tests in CI with SQLite initialization

### Priority 4 — Enhancement (Post-Launch)
18. Add retry logic + circuit breaker for external API calls
19. Add TTL-based idle station cleanup
20. Add data archival (three-tier retention strategy)
21. Add Prometheus metrics endpoint
22. Add audit logging for security events
23. Add HPA, PDB, and network policies
24. Migrate to Azure Key Vault CSI Driver
25. Add Azure Container Registry (replace Docker Hub)
