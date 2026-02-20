# Backend Architecture Design -- IS Packer Production

## 1. Architecture Overview

The production backend is a **Node.js/Express.js** application with **Socket.io** for real-time WebSocket communication. It follows a layered architecture:

```
HTTP/WS Clients
      |
[Middleware Pipeline]  -- CORS, Auth, Validation, Rate Limiting, Logging
      |
[Route Layer]          -- Express route modules (REST) + Socket.io event handlers (WebSocket)
      |
[Service Layer]        -- Business logic, orchestration, external integrations
      |
[Repository Layer]     -- Data access abstraction over multi-database wrapper
      |
[Database Wrapper]     -- Unified interface for SQLite / PostgreSQL / Azure SQL
```

### Key Design Principles

- **Preserve what works**: The POC's layered separation (routes -> services -> repositories) is sound and carries forward.
- **Add security**: JWT-based authentication on all endpoints, WebSocket auth middleware, RBAC enforcement.
- **Add resilience**: Retry with exponential backoff, circuit breaker for external APIs, station state persistence.
- **Add observability**: Structured JSON logging, request correlation IDs, health checks with dependency status.
- **Pragmatic scope**: No microservices split -- the application is small enough for a well-structured monolith deployed to AKS.

---

## 2. Service / Module Structure

### 2.1 Express Application Setup (`server/app.js`)

The Express app is assembled as a standalone module (separate from server startup) to enable testing.

```
server/
  app.js                  -- Express app factory (returns configured app + io)
  server.js               -- Entry point: calls app.js, binds to port
  config/
    app-config.js          -- Azure App Configuration + env var loader
    index.js               -- Centralized config export
  middleware/
    auth.js                -- JWT verification middleware (consumes security domain)
    rbac.js                -- Role-based access control middleware
    cors.js                -- CORS with allowlist
    rate-limit.js          -- Rate limiters (auth, user-creation, general API)
    error-handler.js       -- Centralized error handling + sanitization
    request-logger.js      -- Structured request/response logging
    validation.js          -- Request body validation (joi/zod schemas)
    request-id.js          -- Correlation ID injection (X-Request-ID)
  routes/
    health.routes.js       -- Health, readiness, liveness
    auth.routes.js         -- POST /auth/login, POST /auth/logout
    users.routes.js        -- CRUD /api/users
    reports.routes.js      -- Analytics /api/reports/*
    logs.routes.js         -- Activity & API logs /api/logs/*
    proxy.routes.js        -- External MES API proxy /api/services/*
    settings.routes.js     -- User settings /api/settings/*
  services/
    user.service.js         -- User business logic
    session.service.js      -- Work session lifecycle
    time-tracking.service.js -- Status-based time calculations
    notification.service.js -- FCM push notifications
    fcm-token.service.js    -- Google OAuth JWT token management
    azure-ad-token.service.js -- Azure AD client-credentials token management
    station-state.service.js  -- Station state manager (replaces raw Map)
  repositories/
    user.repository.js      -- User CRUD
    session.repository.js   -- Work session CRUD
    activity.repository.js  -- Activity, API, and status logs
    snapshot.repository.js  -- Activity snapshots
    station-state.repository.js -- Station state persistence (NEW)
  websocket/
    socket-middleware.js     -- Socket.io auth middleware (NEW)
    socket-handlers.js       -- Event handler registration
    handlers/
      station.handlers.js    -- register-station, station-status, disconnect
      help.handlers.js       -- request-help, clear-help
      supervisor.handlers.js -- supervisor-message, acknowledge-message
      status.handlers.js     -- maintenance, out-of-work
      query.handlers.js      -- get-all-stations, get-all-sessions
  database/
    schema-registry.js       -- Table naming convention manager
    db-wrapper.js            -- Multi-database abstraction (SQLite, PostgreSQL, Azure SQL)
    query-helpers.js         -- Common query builder utilities
    migrations/              -- Versioned migration scripts (NEW)
  utils/
    circuit-breaker.js       -- Circuit breaker implementation (NEW)
    retry.js                 -- Retry with exponential backoff (NEW)
    errors.js                -- Custom error classes (NEW)
```

### 2.2 Module Descriptions

| Module | Responsibility | POC Status | Production Changes |
|--------|---------------|------------|-------------------|
| `app.js` | Express app factory | Single `server.js` file | Split into app factory + server entry for testability |
| `config/` | Configuration loading | Singleton with Azure App Config | No change needed; works well |
| `middleware/auth.js` | JWT verification | **Missing** | NEW: Verify JWT tokens from security domain |
| `middleware/rbac.js` | Role enforcement | **Missing** | NEW: Check user roles per endpoint |
| `middleware/cors.js` | CORS headers | Allows all origins (`*`) | Restrict to configured allowlist |
| `middleware/error-handler.js` | Error responses | Exposes system details | Sanitize error messages, add request IDs |
| `middleware/request-logger.js` | Request logging | Console-only | NEW: Structured JSON logging |
| `middleware/request-id.js` | Correlation IDs | **Missing** | NEW: X-Request-ID propagation |
| `middleware/validation.js` | Input validation | Inline basic checks | NEW: Schema-based validation |
| `routes/` | HTTP endpoint handlers | Working | Add auth middleware to all routes |
| `services/` | Business logic | Working well | Add station state service |
| `repositories/` | Data access | Working well | Add station state persistence |
| `websocket/socket-middleware.js` | WS authentication | **Missing -- CRITICAL** | NEW: JWT-based WS auth |
| `websocket/handlers/` | WS event handlers | Single 400-line file | Split into focused handler modules |
| `utils/circuit-breaker.js` | Resilience | **Missing** | NEW: For Azure AD + MES APIs |
| `utils/retry.js` | Resilience | **Missing** | NEW: Exponential backoff for external calls |

---

## 3. API Endpoint Catalog

### 3.1 REST Endpoints

All endpoints (except health) require JWT authentication. Role requirements noted per endpoint.

#### Health Checks (Unauthenticated)

| Method | Path | Description | Auth | Features |
|--------|------|-------------|------|----------|
| GET | `/health` | Overall health status | None | feat-011, feat-809 |
| GET | `/health/ready` | Kubernetes readiness probe | None | feat-011, feat-608 |
| GET | `/health/live` | Kubernetes liveness probe | None | feat-011, feat-608 |

**Production Enhancement**: The `/health` endpoint will include dependency status (database, Azure AD reachability, FCM reachability) and version information from build metadata.

#### Authentication

| Method | Path | Description | Auth | Rate Limit | Features |
|--------|------|-------------|------|------------|----------|
| POST | `/auth/login` | User login (returns JWT) | None | 5/15min/IP | feat-001, feat-200 |
| POST | `/auth/logout` | Invalidate session | JWT | None | NEW |

**Production Enhancement**: Login returns a signed JWT (from security domain) instead of raw user data. The response includes `{ token, user: { id, username, first_name, last_name, roles } }`.

#### User Management

| Method | Path | Description | Auth | Role | Rate Limit | Features |
|--------|------|-------------|------|------|------------|----------|
| GET | `/api/users` | List all users | JWT | supervisor, system_admin | None | feat-201, feat-305 |
| POST | `/api/users` | Create user | JWT | system_admin | 10/hr/IP | feat-201, feat-305 |
| PUT | `/api/users/:userId` | Update user | JWT | system_admin | None | feat-201, feat-305 |
| DELETE | `/api/users/:userId` | Delete user | JWT | system_admin | None | feat-201, feat-305 |
| GET | `/api/users/:userId` | Get single user | JWT | supervisor, system_admin | None | feat-305 |

#### Reports & Analytics

| Method | Path | Description | Auth | Role | Features |
|--------|------|-------------|------|------|----------|
| GET | `/api/reports/daily-summary` | Daily summary by packer | JWT | supervisor, system_admin | feat-006 |
| GET | `/api/reports/packer-history` | Individual packer history | JWT | supervisor, system_admin | feat-006 |
| GET | `/api/reports/packers` | Distinct packer list | JWT | supervisor, system_admin | feat-006 |
| GET | `/api/reports/date-range-summary` | Date range aggregate | JWT | supervisor, system_admin | feat-006 |

#### Activity & API Logs

| Method | Path | Description | Auth | Role | Features |
|--------|------|-------------|------|------|----------|
| POST | `/api/logs/api` | Save API log | JWT | packer, supervisor | feat-005, feat-308 |
| GET | `/api/logs/api` | Query API logs | JWT | supervisor, system_admin | feat-005, feat-308 |
| POST | `/api/logs/activity` | Save activity log | JWT | packer, supervisor | feat-005, feat-308 |
| GET | `/api/logs/activity` | Query activity logs | JWT | supervisor, system_admin | feat-005, feat-308 |

#### External API Proxy

| Method | Path | Description | Auth | Features |
|--------|------|-------------|------|----------|
| ALL | `/api/services/*` | Proxy to MES/manufacturing APIs | JWT | feat-010, feat-804 |
| POST | `/report-issue` | Client error reporting | JWT | feat-007, feat-806 |
| GET | `/api/azure-token` | **REMOVED** -- tokens no longer exposed to client | -- | -- |

**Production Enhancement**: The `/api/azure-token` endpoint is removed. Azure AD tokens are only used server-side for proxy authentication, never exposed to clients.

#### User Settings

| Method | Path | Description | Auth | Role | Features |
|--------|------|-------------|------|------|----------|
| GET | `/api/settings/:userId` | Get user settings | JWT | self, system_admin | feat-503 |
| PUT | `/api/settings/:userId` | Update user settings | JWT | self, system_admin | feat-503 |

### 3.2 WebSocket Events

All WebSocket connections require JWT authentication via the `socket-middleware.js` handshake interceptor.

#### Client -> Server Events

| Event | Payload | Emitter | Auth Required | Features |
|-------|---------|---------|--------------|----------|
| `register-station` | `{ stationId, currentUser, userRole, computerName }` | Packer/Supervisor | JWT (verified at handshake) | feat-100 |
| `station-status` | `{ stationId, itemsPacked, boxesPacked, picklistsLoaded, status }` | Packer | JWT + role: packer | feat-101 |
| `request-help` | `{ message }` | Packer | JWT + role: packer | feat-102 |
| `clear-help` | `{ username }` | Supervisor | JWT + role: supervisor | feat-102 |
| `maintenance` | `{ stationId, maintenance: boolean }` | Packer | JWT + role: packer | feat-103 |
| `out-of-work` | `{ stationId, outOfWork: boolean }` | Packer | JWT + role: packer | feat-104 |
| `supervisor-message` | `{ username, message, from, timestamp }` | Supervisor | JWT + role: supervisor | feat-105 |
| `acknowledge-message` | `{ stationId }` | Packer | JWT + role: packer | feat-105 |
| `get-all-stations` | (none) | Any | JWT | feat-109 |
| `get-all-sessions` | (none) | Any | JWT (backward compat) | feat-109 |

#### Server -> Client Events

| Event | Payload | Recipient | Features |
|-------|---------|-----------|----------|
| `station-update` | `StationData[]` | All connected (via rooms) | feat-106 |
| `help-request` | `{ stationId, username, message, timestamp }` | Supervisors (via room) | feat-102 |
| `supervisor-message` | `{ from, message, timestamp }` | Target packer | feat-105 |
| `login-blocked` | `{ message, existingStationId }` | Requesting packer | feat-100 |
| `error` | `{ message, code }` | Requesting client | Error handling |

---

## 4. WebSocket Architecture

### 4.1 Connection Lifecycle

```
Client connects with JWT in auth handshake
    |
[socket-middleware.js] verifies JWT, extracts user info
    |  FAIL -> socket.disconnect() with error
    |
socket.user = { id, username, roles }  -- attached to socket
    |
Client emits 'register-station'
    |
[station.handlers.js]
    |-- Validates user via userService
    |-- Checks duplicate login (packers only)
    |-- Creates database session (packers only)
    |-- Joins appropriate rooms
    |-- Stores station data in StationStateService
    |-- Broadcasts station-update to 'supervisors' room
    |
... normal operation ...
    |
Client disconnects
    |
[station.handlers.js - handleDisconnect]
    |-- Closes database session
    |-- Marks station idle
    |-- Broadcasts update
    |-- Schedules idle station cleanup (TTL)
```

### 4.2 WebSocket Authentication Middleware (NEW -- CRITICAL FIX)

The POC has zero authentication on WebSocket events. The production system adds a Socket.io middleware that runs on every connection handshake:

```javascript
// socket-middleware.js
io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
  if (!token) return next(new Error('Authentication required'));

  try {
    const decoded = verifyJwt(token);  // From security domain
    socket.user = decoded;
    next();
  } catch (err) {
    next(new Error('Invalid token'));
  }
});
```

Additionally, individual event handlers validate that `socket.user.roles` contains the required role for that operation (e.g., only supervisors can emit `supervisor-message`).

### 4.3 Room Management (NEW -- FIXES O(n^2) BROADCAST)

The POC broadcasts the full station array to **all** connected clients on every state change via `io.emit()`. This is O(n^2) with growing clients.

Production design introduces Socket.io rooms:

| Room | Members | Purpose |
|------|---------|---------|
| `supervisors` | All supervisor connections | Receive all station-update broadcasts |
| `station:{stationId}` | The packer at that station | Targeted messages to specific packers |
| `authenticated` | All authenticated connections | General broadcasts |

**Broadcasting strategy**:
- `station-update` events are sent to the `supervisors` room only (supervisors need the full picture).
- Individual packer clients only receive events targeted at their station room (`station:{stationId}`).
- Help requests are broadcast to the `supervisors` room specifically.
- This reduces per-event broadcast from O(all_clients) to O(supervisors + 1).

### 4.4 Station State Service (NEW -- FIXES IN-MEMORY STATE LOSS)

The POC uses a plain `Map()` for station state, which is lost on restart. The production design introduces `StationStateService`:

```
StationStateService
  |-- In-memory Map (hot cache, same as POC)
  |-- Periodic persistence to database (every 30 seconds)
  |-- Recovery on startup: load last-known state from DB
  |-- Idle station cleanup: remove stations idle > configurable TTL (default 8 hours)
  |-- Bounded size: max stations cap to prevent unbounded memory growth
```

The `station-state.repository.js` persists station snapshots to a `station_state` database table, enabling recovery after restarts. This is a pragmatic approach -- we keep the fast in-memory path for real-time operations and add a persistence layer for durability.

### 4.5 Handler Module Split

The POC's single `socket-handlers.js` (400 lines) is split into focused modules:

| Handler Module | Events | Features |
|---------------|--------|----------|
| `station.handlers.js` | register-station, station-status, disconnect | feat-100, feat-101, feat-107 |
| `help.handlers.js` | request-help, clear-help | feat-102 |
| `supervisor.handlers.js` | supervisor-message, acknowledge-message | feat-105, feat-004 |
| `status.handlers.js` | maintenance, out-of-work | feat-103, feat-104 |
| `query.handlers.js` | get-all-stations, get-all-sessions | feat-109 |

Each handler module receives dependencies via constructor injection (same pattern as POC) but is scoped to a single concern.

---

## 5. Middleware Pipeline

Request processing flows through middleware in this order:

```
1. request-id.js        -- Assign/propagate X-Request-ID
2. request-logger.js    -- Log incoming request
3. cors.js              -- CORS with origin allowlist
4. express.json()       -- Body parsing
5. rate-limit.js        -- Per-route rate limiting
6. auth.js              -- JWT verification (skip for /health, /auth/login)
7. rbac.js              -- Role authorization (per-route)
8. validation.js        -- Request body/param validation (per-route)
9. [Route Handler]      -- Business logic
10. error-handler.js    -- Catch-all error handling + sanitization
```

### 5.1 CORS Middleware (PRODUCTION FIX)

The POC allows all origins (`Access-Control-Allow-Origin: *`). Production uses an allowlist:

```javascript
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').filter(Boolean);

// If no origins configured, default to same-origin only
// In production: set CORS_ALLOWED_ORIGINS=https://packer.company.com,https://supervisor.company.com
```

### 5.2 Error Handler (PRODUCTION FIX)

The POC's error handler exposes raw `error.message` to clients. Production sanitizes:

```javascript
function errorHandler(err, req, res, next) {
  const requestId = req.id || 'unknown';

  // Log full error server-side
  logger.error({ err, requestId, method: req.method, url: req.url });

  // Sanitize client response
  const statusCode = err.statusCode || 500;
  const clientMessage = statusCode >= 500
    ? 'An internal error occurred'  // Never expose 500-level details
    : err.clientMessage || err.message;  // 4xx can include safe messages

  res.status(statusCode).json({
    error: clientMessage,
    code: err.code || 'INTERNAL_ERROR',
    requestId,
    timestamp: new Date().toISOString()
  });
}
```

### 5.3 Request Logger

All requests are logged as structured JSON for observability:

```json
{
  "level": "info",
  "timestamp": "2026-02-20T19:00:00.000Z",
  "requestId": "abc-123",
  "method": "GET",
  "path": "/api/reports/daily-summary",
  "statusCode": 200,
  "durationMs": 45,
  "userId": 12,
  "userRole": "supervisor",
  "ip": "10.0.0.1"
}
```

---

## 6. External API Proxy Design

### 6.1 Azure AD Token Management

The POC's `AzureADTokenService` is solid. Production adds:

- **Retry with exponential backoff**: Token fetch failures retry 3 times with 1s, 2s, 4s delays.
- **Circuit breaker**: After 5 consecutive failures in 60 seconds, the circuit opens for 30 seconds. During open state, requests fail immediately with a clear error message rather than waiting for timeouts.
- **Token refresh buffer**: Existing 5-minute buffer before expiry is maintained.
- **Configurable via environment**: `AZURE_TOKEN_RETRY_COUNT`, `AZURE_TOKEN_CIRCUIT_THRESHOLD`.

### 6.2 MES API Proxy (`/api/services/*`)

The POC uses raw Node.js `https.request`. Production improvements:

- **Use `node-fetch` or `undici`**: Cleaner API, better error handling, built-in timeout support.
- **Request timeout**: 30-second timeout per proxy request (configurable via `PROXY_TIMEOUT_MS`).
- **Retry logic**: Retries on 502/503/504 responses, up to 2 retries with exponential backoff.
- **Circuit breaker**: Wraps the proxy with a circuit breaker (shared state for the MES API target).
- **Request/response logging**: Logs proxy requests at `debug` level with duration.
- **Removed token exposure**: The `/api/azure-token` endpoint is removed -- tokens stay server-side only.

### 6.3 Circuit Breaker Pattern (NEW)

```javascript
class CircuitBreaker {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold || 5;
    this.resetTimeout = options.resetTimeout || 30000;  // 30 seconds
    this.state = 'CLOSED';  // CLOSED | OPEN | HALF_OPEN
    this.failureCount = 0;
    this.lastFailureTime = null;
  }

  async execute(fn) {
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailureTime > this.resetTimeout) {
        this.state = 'HALF_OPEN';
      } else {
        throw new CircuitBreakerOpenError('Circuit breaker is open');
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }
}
```

Applied to:
- Azure AD token fetching
- MES API proxy requests
- FCM notification delivery

---

## 7. Integration Services

### 7.1 Firebase Cloud Messaging (FCM)

The POC's FCM implementation works but has issues:

| Issue | POC | Production Fix |
|-------|-----|----------------|
| Hardcoded project ID | `packing-app-b4806` in source | Move to `FCM_PROJECT_ID` env var |
| No retry on failure | Single attempt | Retry 2x with backoff |
| No circuit breaker | Cascading failures possible | Add circuit breaker |
| Token caching | 55-minute cache | Keep as-is (working well) |

### 7.2 Azure App Configuration

The POC's `ConfigurationService` works well. Production adds:

- **Periodic refresh**: Refresh cache every 5 minutes (configurable) to pick up runtime config changes.
- **Graceful degradation**: If refresh fails, continue with cached values and log warning.

### 7.3 Notification Service Enhancements

- Add structured logging for all notification attempts (success/failure).
- Add metrics counters: `notifications_sent_total`, `notifications_failed_total`.
- Make notification failures non-blocking (already is in POC, but formalize with explicit catch-and-log).

---

## 8. Health Check Design

### 8.1 Endpoint Contracts

**GET /health** (comprehensive status)
```json
{
  "status": "ok",
  "version": "1.0.0",
  "uptime": 3600,
  "timestamp": "2026-02-20T19:00:00.000Z",
  "dependencies": {
    "database": { "status": "connected", "type": "azuresql", "latencyMs": 5 },
    "azureAd": { "status": "healthy", "hasValidToken": true },
    "fcm": { "status": "configured", "hasServiceAccount": true }
  },
  "stations": {
    "active": 12,
    "idle": 3,
    "total": 15
  }
}
```

**GET /health/ready** (Kubernetes readiness)
- Returns 200 if database is connected AND responsive (test query).
- Returns 503 if database is not ready.
- This gates traffic routing; a pod is not marked Ready until DB is up.

**GET /health/live** (Kubernetes liveness)
- Returns 200 if the process is alive and not deadlocked.
- Keep simple -- no external dependency checks (to avoid false positives killing healthy pods).

---

## 9. Error Handling Strategy

### 9.1 Custom Error Classes

```javascript
class AppError extends Error {
  constructor(message, statusCode, code, clientMessage) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.clientMessage = clientMessage || message;
  }
}

class ValidationError extends AppError {
  constructor(message, details) {
    super(message, 400, 'VALIDATION_ERROR');
    this.details = details;
  }
}

class AuthenticationError extends AppError {
  constructor() {
    super('Authentication required', 401, 'AUTH_REQUIRED', 'Authentication required');
  }
}

class AuthorizationError extends AppError {
  constructor() {
    super('Insufficient permissions', 403, 'FORBIDDEN', 'Insufficient permissions');
  }
}

class NotFoundError extends AppError {
  constructor(resource) {
    super(`${resource} not found`, 404, 'NOT_FOUND', `${resource} not found`);
  }
}

class ExternalServiceError extends AppError {
  constructor(service, originalError) {
    super(`External service error: ${service}`, 502, 'EXTERNAL_SERVICE_ERROR',
      'An external service is temporarily unavailable');
    this.originalError = originalError;
  }
}

class CircuitBreakerOpenError extends AppError {
  constructor(service) {
    super(`Circuit breaker open for ${service}`, 503, 'SERVICE_UNAVAILABLE',
      'Service temporarily unavailable, please retry shortly');
  }
}
```

### 9.2 Error Sanitization Rules

| Status Code Range | Client Sees | Server Logs |
|-------------------|-------------|-------------|
| 400-499 | Safe `clientMessage` + validation details | Full error with stack |
| 500-599 | Generic "An internal error occurred" | Full error with stack |
| WebSocket errors | `{ message, code }` with safe text | Full error in logs |

### 9.3 Unhandled Rejection / Exception

```javascript
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled rejection');
  // Do NOT exit -- let Kubernetes health check detect if unhealthy
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  // Graceful shutdown: stop accepting new connections, drain existing
  gracefulShutdown();
});
```

---

## 10. Cross-Domain Interface Contracts

### 10.1 From Security Domain (Consumed)

| Interface | Description |
|-----------|-------------|
| `verifyJwt(token): DecodedUser` | Verify JWT and return `{ id, username, roles[], exp }` |
| `signJwt(user): string` | Sign a JWT for a user (used by auth.routes.js on login) |
| `requireAuth` middleware | Express middleware that populates `req.user` |
| `requireRole(role)` middleware | Express middleware that checks `req.user.roles` |

### 10.2 From Data Domain (Consumed)

| Interface | Description |
|-----------|-------------|
| `DatabaseWrapper` | Multi-database abstraction (SQLite, PostgreSQL, Azure SQL) |
| `SchemaRegistry` | Table naming convention management |
| Repository base pattern | Standard `prepare().get/all/run()` interface |

### 10.3 To Frontend Domain (Exposed)

| Interface Type | Contract |
|----------------|----------|
| REST API | All endpoints in Section 3.1 with JSON request/response bodies |
| WebSocket Events | All events in Section 3.2 with typed payloads |
| Authentication | JWT token in `Authorization: Bearer <token>` header (REST) and `socket.handshake.auth.token` (WebSocket) |

### 10.4 To Infrastructure Domain (Exposed)

| Interface | Description |
|-----------|-------------|
| `/health` | Comprehensive health status (JSON) |
| `/health/ready` | Kubernetes readiness probe (200/503) |
| `/health/live` | Kubernetes liveness probe (200) |
| Structured logs | JSON-formatted log lines to stdout for log aggregation |
| Metrics format | Standard counters/gauges for monitoring (future enhancement) |

---

## 11. Migration Notes from POC

### 11.1 What Carries Forward Unchanged

- **Repository pattern**: The POC's repository layer is clean and well-structured. All four repositories (`user`, `session`, `activity`, `snapshot`) carry forward with no changes to their interfaces.
- **Service layer**: `SessionService`, `UserService`, `TimeTrackingService` are solid. Their internal logic is unchanged.
- **Database wrapper**: The multi-database abstraction with parameter conversion is production-ready.
- **Schema registry**: Table naming convention management is clean and carries forward.
- **Rate limiting**: Existing rate limiters for auth and user creation are well-configured.
- **Health check endpoints**: Readiness/liveness pattern is correct for Kubernetes.

### 11.2 What Changes

| Area | POC | Production |
|------|-----|-----------|
| Authentication | Username-only lookup, no JWT | JWT-based auth on all endpoints |
| WebSocket auth | None | JWT verification at handshake |
| CORS | `Access-Control-Allow-Origin: *` | Configurable origin allowlist |
| Error responses | Raw `error.message` exposed | Sanitized client messages |
| Station state | In-memory Map only | In-memory + periodic DB persistence |
| Broadcasting | `io.emit()` to all clients | Room-based targeted broadcasting |
| External API calls | Single attempt, no timeout | Retry + circuit breaker + timeout |
| Logging | `console.log` | Structured JSON logging |
| FCM project ID | Hardcoded | Environment variable |
| `/api/azure-token` | Exposed to clients | Removed (server-side only) |
| Socket handlers | Single 400-line file | Split into 5 focused handler modules |
| `server.js` | App + server in one file | App factory separated for testing |
| Idle stations | Retained forever in Map | TTL-based cleanup |

### 11.3 What is NOT Changed (Explicitly)

- **No microservices split**: The application stays as a single deployable unit. The scale (< 50 concurrent stations) does not justify the operational overhead of microservices.
- **No ORM**: The direct SQL approach with parameterized queries and the db-wrapper abstraction is the right fit. An ORM would add complexity without meaningful benefit for this query profile.
- **No Redis/external cache**: Station state persistence uses the existing database. Redis would be justified only at significantly higher scale.
- **No API versioning prefix**: The API surface is internal (not public). Versioning via `/v1/` prefix is deferred until there is a concrete need for backward-incompatible changes.
