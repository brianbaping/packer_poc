# Production Plan — is-packer-poc

**Generated:** 2026-02-20
**Total Tasks:** 37
**Estimated Waves:** 12
**Features Covered:** 90 / 90

---

## Executive Summary

This plan builds the `is-packer-poc` production system from the ground up using a 12-wave execution model with maximum parallelism at each wave. The architecture is a modular monolith: a single Node.js/Express server co-located with two React SPAs behind nginx, all containerized and deployed to AKS via Kustomize.

The build strategy follows a **data-first, services-second, wires-last** approach:

1. **Waves 1–3 (Foundation):** Monorepo scaffold, database schema migrations, configuration service, shared frontend library, Docker, and Kubernetes manifests are laid in parallel. These establish every contract other tasks depend on.

2. **Waves 4–7 (Core Services):** Database service, Redis, all repositories, all backend services (auth, sessions, station state, notifications, time tracking, observability) and middleware are built in dependency order with heavy parallelism — up to 6 agents working simultaneously.

3. **Waves 8–9 (Application Layer):** All 6 route/handler implementations built in parallel, followed by both frontend apps in parallel.

4. **Wave 10 (Integration):** Server Bootstrap wires everything together into the runnable application.

5. **Waves 11–12 (Production Readiness):** CI/CD workflows, then integration tests and E2E tests against the assembled system.

Key production improvements over the POC addressed by this plan:

- **JWT authentication** replaces username-only auth (task-015, task-022)
- **Redis-backed station state** replaces in-memory Map (task-017)
- **Persistent error reporting** with database storage (task-024)
- **Restricted CORS** via configurable allowlist (task-018)
- **WebSocket JWT authentication** on connection handshake (task-019)
- **Zod input validation** on all REST and WebSocket boundaries (task-018, task-026)
- **pino structured logging** replaces console.log (task-027)
- **Tiered data retention** with partition drops and scheduled cleanup (task-010)
- **Full CI/CD pipeline** with staging approval gate and automated prod rollback (task-034)

---

## Wave 1 — Foundation

**Rationale:** No-dependency tasks that establish the project skeleton. Must complete before any code is written.

### Tasks

- **task-001:** Scaffold monorepo project structure (`shared`)
- **task-035:** Create environment configuration files (`devops`)

---

## Wave 2 — Contracts and Shared Code

**Rationale:** Database schema (the data contract), configuration service (the runtime dependency), and shared frontend library (the frontend contract) can all be built in parallel once the scaffold exists.

### Tasks

- **task-002:** Write database migration files (`data`)
- **task-003:** Implement Configuration Service (`backend`)
- **task-029:** Build Shared Frontend Library (@packing/shared) (`frontend`)

---

## Wave 3 — Database Service, Docker, and Kubernetes

**Rationale:** DatabaseService requires migrations + ConfigurationService. Docker and Kubernetes manifests only need the scaffold and can be authored in parallel with backend data layer work.

### Tasks

- **task-004:** Implement Database Service (`data`)
- **task-032:** Create multi-stage Dockerfile (`devops`)
- **task-033:** Create Kubernetes manifests (base + overlays) (`devops`)

---

## Wave 4 — Migration Runner and Redis Service + FCM Token Service

**Rationale:** Migration Runner and RedisService depend on DatabaseService. FCM Token Service depends only on ConfigurationService and can proceed in parallel.

### Tasks

- **task-005:** Implement Migration Runner and Redis Service (`data`)
- **task-011:** Implement FCM Token Service (`backend`)

---

## Wave 5 — Repositories, Azure AD Token Service, Security Audit Service

**Rationale:** All five repositories depend on DatabaseService and RedisService being available. AzureAdTokenService depends on ConfigurationService + RedisService (Redis-shared token cache). SecurityAuditService depends on DatabaseService. Maximum parallelism: 6 agents simultaneously.

### Tasks

- **task-006:** Implement User Repository (`data`)
- **task-007:** Implement Session Repository (`data`)
- **task-008:** Implement Activity and Snapshot Repositories (`data`)
- **task-009:** Implement User Settings Repository (`data`)
- **task-012:** Implement Azure AD Token Service (`backend`)
- **task-016:** Implement Security Audit Service (`backend`)

---

## Wave 6 — Business Logic Services

**Rationale:** Higher-level services that orchestrate repositories. Data Retention needs repositories. Notification Service needs FCM Token + Activity Repository. Time Tracking and Session Services need session and activity repositories. Auth Service needs User Repository + Redis + Security Audit. Station State needs Redis. Observability needs DB + Config.

### Tasks

- **task-010:** Implement Data Retention Manager (`data`)
- **task-013:** Implement Notification Service (`backend`)
- **task-014:** Implement Time Tracking and Session Services (`backend`)
- **task-015:** Implement Authentication and Authorization Services (`backend`)
- **task-017:** Implement Station State Service (`backend`)
- **task-027:** Implement Observability — pino logging + Prometheus metrics (`backend`)

---

## Wave 7 — Middleware Pipeline

**Rationale:** Express middleware depends on ConfigurationService, RedisService (rate limiting), SecurityAuditService (rate limit audit events), and AuthService (JWT verification). WebSocket auth middleware depends on AuthService + SecurityAuditService. Health check routes depend on DatabaseService + RedisService. These three tasks run in parallel.

### Tasks

- **task-018:** Implement Express Middleware Pipeline (`backend`)
- **task-019:** Implement WebSocket Authentication Middleware (`backend`)
- **task-020:** Implement Health Check Service (`backend`)

---

## Wave 8 — Route Implementations and Socket Handlers

**Rationale:** All route implementations depend on their respective services and the middleware pipeline. Socket handlers depend on Session Service, Station State Service, and WebSocket auth middleware. All 6 tasks are fully independent of each other — maximum parallelism.

### Tasks

- **task-021:** Implement User Management Routes (`backend`)
- **task-022:** Implement Authentication Routes (`backend`)
- **task-023:** Implement Reports Routes (`backend`)
- **task-024:** Implement Logging and Error Reporting Routes (`backend`)
- **task-025:** Implement Audit Log Route and MES Proxy Routes (`backend`)
- **task-026:** Implement Socket.IO Event Handlers (`backend`)

---

## Wave 9 — Frontend Applications

**Rationale:** Both React SPAs depend on the shared library (task-029) being complete with all API client, WebSocket client, hooks, and context definitions. The two apps are independent of each other.

### Tasks

- **task-030:** Build Packer Station Application (`frontend`)
- **task-031:** Build Supervisor Dashboard Application (`frontend`)

---

## Wave 10 — Server Bootstrap

**Rationale:** Server Bootstrap is the final integration point. It wires all services, repositories, middleware, routes, and Socket.IO into a running application. This task blocks on the completion of every backend route, middleware, and observability task.

### Tasks

- **task-028:** Implement Server Bootstrap (`backend`)

---

## Wave 11 — CI/CD Workflows

**Rationale:** CI/CD workflows are authored after Docker and Kubernetes manifests exist and the application can be built. They reference the complete artifact pipeline.

### Tasks

- **task-034:** Create GitHub Actions CI/CD workflows (`devops`)

---

## Wave 12 — Quality Assurance

**Rationale:** Integration tests and E2E tests can only be written against the fully assembled application. Both test suites run in parallel — integration tests use testcontainers for real DB/Redis, E2E tests use Playwright against the full stack.

### Tasks

- **task-036:** Write integration test suite (`qa`)
- **task-037:** Write Playwright E2E tests (`qa`)

---

## Critical Path

The longest dependency chain runs through the backend data and auth layers:

```
task-001 → task-003 → task-004 → task-005 → task-006 → task-015 → task-018 → task-022 → task-028 → task-036
```

**Interpretation:**

- Monorepo scaffold → Configuration → Database Service → Redis Service → User Repository → Auth Service → Middleware Pipeline → Auth Routes → Server Bootstrap → Integration Tests
- This chain has **10 steps** and represents the minimum calendar time to reach a testable backend
- Any delay on the critical path delays the entire delivery; other tracks (frontend, devops) have float
- The **Auth Service** (task-015) is the highest-risk task on the critical path due to bcrypt, JWT, refresh token rotation, and Redis denylist logic

---

## Risk Areas

### 1. Authentication Implementation Complexity (task-015, task-022)

The JWT authentication system is a complete replacement of the POC username-only flow. The refresh token rotation pattern (invalidate old, issue new), HttpOnly cookie handling, and Redis-backed denylist for logout are all new. **Mitigation:** Comprehensive unit tests with mocked time and explicit refresh-rotation tests. Treat auth service as the highest-priority review item.

### 2. Time Tracking Accuracy (task-014)

The `calculateTimeBreakdown()` function processes TIMESTAMPTZ status logs. The POC had known issues with timezone variations. The production implementation must handle: midnight-spanning sessions, sessions created in different timezones, and single-entry logs (session never changed status). **Mitigation:** 5+ unit test scenarios covering each edge case explicitly enumerated in task-014.

### 3. Redis Fallback Consistency (task-005, task-017)

StationStateService and rate limiting both fall back to in-memory behavior when Redis is unavailable. In a multi-pod deployment, the fallback silently breaks cross-pod consistency. **Mitigation:** Fallback only enabled when `REDIS_URL` is absent (local dev); production deployments must have Redis. Log a prominent warning when fallback mode is active.

### 4. Database Migration Ordering (task-002)

11 migration files with foreign keys between tables must run in strict dependency order. Partition creation in migrations 006/007 requires initial partition tables to be created immediately — if the partition range expression is wrong, migrations will fail on startup. **Mitigation:** Run migrations against a local PostgreSQL instance as part of task-002 acceptance before marking complete.

### 5. WebSocket Scalability (task-017, task-026, task-028)

Socket.IO multi-pod broadcasting requires the Redis adapter (socket.io-redis). If the adapter isn't wired correctly in server bootstrap, supervisor dashboards will only see stations registered to the same pod. **Mitigation:** Include multi-pod Socket.IO adapter configuration explicitly in task-028 acceptance criteria; integration tests in task-036 verify cross-connection broadcasting.

### 6. Frontend Build Configuration (task-030, task-031)

Packer app base URL is `/` and supervisor app base URL is `/supervisor/`. Vite's `base` config, React Router (if used), and nginx's `try_files` directive must all align. A misconfigured base path causes hard reloads to 404. **Mitigation:** Both vite.config.js files explicitly set `base` per the design; nginx.conf `try_files` is tested in Docker build acceptance.

### 7. Secret Surface Area (task-003, task-035)

The system has 8 secrets (JWT keys, DB password, Azure AD client secret, Firebase private key, etc.). In production, all must come from Azure Key Vault. `.env.example` must never contain real values. **Mitigation:** .env.test uses dummy values; CI/CD uses OIDC (no long-lived secrets); Key Vault integration verified in ConfigurationService unit tests.

---

## Feature Coverage Matrix

| Feature Range                | Tasks Covering     |
| ---------------------------- | ------------------ |
| feat-001, feat-200           | task-028           |
| feat-002, feat-003           | task-018           |
| feat-004                     | task-020           |
| feat-005, feat-300           | task-015, task-022 |
| feat-006                     | task-021           |
| feat-007, feat-008           | task-023           |
| feat-009, feat-010, feat-011 | task-024, task-027 |
| feat-012                     | task-024           |
| feat-013, feat-350           | task-012, task-025 |
| feat-014                     | task-025           |
| feat-015                     | task-003           |
| feat-100                     | task-004           |
| feat-101, feat-102           | task-002, task-004 |
| feat-110                     | task-006           |
| feat-120                     | task-007           |
| feat-130, feat-160           | task-008           |
| feat-140                     | task-008           |
| feat-150                     | task-010           |
| feat-210–feat-280            | task-026           |
| feat-310                     | task-014           |
| feat-320                     | task-014           |
| feat-360                     | task-011           |
| feat-400, feat-410           | task-013           |
| feat-500–feat-560            | task-030           |
| feat-600–feat-640            | task-031           |
| feat-700–feat-770            | task-029           |
| feat-800, feat-810, feat-820 | task-032           |
| feat-830, feat-840, feat-850 | task-033           |
| feat-860                     | task-034           |
| feat-870                     | task-036, task-037 |
| feat-880                     | task-035           |
| feat-890                     | task-005           |
