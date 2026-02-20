# Backend Architecture Design

**Domain:** design-backend
**Specialist:** backend-designer
**Generated:** 2026-02-20

---

## 1. Overall Service Structure

The production backend retains the **modular monolith** approach from the POC but reorganizes it into clearly bounded service modules with well-defined interfaces. The server remains a single deployable Node.js process hosting both the Express HTTP API and the Socket.IO real-time layer, but internally each concern is isolated behind service and repository boundaries.

### Directory Layout

```
server/
  index.js                          # Entry point, bootstrap orchestration
  config/
    app-config.js                   # Azure App Configuration + env fallback
    redis.js                        # Redis client initialization
  middleware/
    cors.js                         # CORS with allowlisted origins
    error-handler.js                # Centralized error handling
    rate-limit.js                   # Rate limiting (auth, user creation, general)
    request-logger.js               # Structured request/response logging
    validate.js                     # Generic Zod validation middleware factory
  routes/
    auth.routes.js                  # POST /auth/login
    users.routes.js                 # CRUD /api/users
    reports.routes.js               # GET /api/reports/*
    logs.routes.js                  # POST/GET /api/logs/*
    proxy.routes.js                 # /report-issue, /api/azure-token, /api/services/*
    health.routes.js                # /health, /health/ready, /health/live
  websocket/
    socket-handlers.js              # Socket.IO event registration and dispatch
    events.js                       # Event name constants (shared source of truth)
    schemas.js                      # Zod schemas for all WebSocket event payloads
  services/
    user.service.js                 # User auth and management logic
    session.service.js              # Work session lifecycle
    time-tracking.service.js        # Status-based time accumulation
    notification.service.js         # FCM notification dispatch
    fcm-token.service.js            # Google OAuth JWT for FCM
    azure-ad-token.service.js       # Azure AD client credentials flow
    station-state.service.js        # Station state manager (Redis-backed)
    error-report.service.js         # Error report persistence + notification
  repositories/
    user.repository.js
    session.repository.js
    activity.repository.js
    snapshot.repository.js
    error-report.repository.js      # NEW: persists frontend error reports
  database/
    schema-registry.js              # Table name mapping (modern/legacy)
    db-wrapper.js                   # Multi-backend SQL abstraction
    query-helpers.js                # Reusable query builders
  validation/
    auth.schemas.js                 # Zod schemas for auth endpoints
    user.schemas.js                 # Zod schemas for user endpoints
    log.schemas.js                  # Zod schemas for log endpoints
    report.schemas.js               # Zod schemas for report endpoints
    proxy.schemas.js                # Zod schemas for proxy/error-report endpoints
```

### Key Architectural Principles

1. **Dependency Injection:** All services and repositories receive their dependencies through constructor parameters. No module-level singletons beyond configuration and database wrapper.
2. **Repository Pattern:** All SQL access is encapsulated in repository classes. Services never construct SQL directly.
3. **Service Layer:** All business logic lives in service classes. Routes are thin handlers that validate input, call a service, and format the response.
4. **Validation at the Boundary:** Every REST endpoint and WebSocket event validates its payload using Zod schemas before any business logic executes.
5. **Structured Error Handling:** A centralized error handler middleware catches all uncaught errors, logs them with structured context, and returns consistent error responses.

---

## 2. API Endpoint Design

All REST endpoints are prefixed according to their domain. The existing URL structure is preserved for backward compatibility with the frontend clients.

### 2.1 Health Check Endpoints (feat-004)

| Method | Path            | Description                                                                                 |
| ------ | --------------- | ------------------------------------------------------------------------------------------- |
| GET    | `/health`       | Overall health status with database connectivity, service account status, FCM configuration |
| GET    | `/health/ready` | Kubernetes readiness probe -- returns 200 if database is connected, 503 otherwise           |
| GET    | `/health/live`  | Kubernetes liveness probe -- always returns 200                                             |

**Production Enhancement:** The `/health` endpoint additionally reports Redis connectivity status and returns a structured JSON body with version info, uptime, and dependency health checks.

### 2.2 Authentication Endpoints (feat-005)

| Method | Path          | Description                                                         |
| ------ | ------------- | ------------------------------------------------------------------- |
| POST   | `/auth/login` | Authenticate user by username, return user object with parsed roles |

**Request Validation (Zod):**

```
{ username: z.string().min(1).max(255), workstationId: z.string().optional() }
```

**Rate Limiting:** 5 attempts per 15 minutes per IP (existing behavior, preserved).

**Response:**

```json
{
  "success": true,
  "user": {
    "id": 1,
    "username": "jsmith",
    "first_name": "John",
    "last_name": "Smith",
    "roles": ["packer"],
    "workstationId": "WS-01"
  }
}
```

### 2.3 User Management Endpoints (feat-006)

| Method | Path                 | Description                                |
| ------ | -------------------- | ------------------------------------------ |
| GET    | `/api/users`         | List all users with parsed roles           |
| POST   | `/api/users`         | Create new user (rate limited: 10/hour/IP) |
| PUT    | `/api/users/:userId` | Update user by ID                          |
| DELETE | `/api/users/:userId` | Delete user by ID                          |

**Request Validation (Zod) for POST/PUT:**

```
{
  username: z.string().min(1).max(255),
  roles: z.array(z.string().min(1)).min(1),
  first_name: z.string().max(255).nullable().optional(),
  last_name: z.string().max(255).nullable().optional()
}
```

**Path Param Validation:** `userId` must be a positive integer.

### 2.4 Report Endpoints (feat-007, feat-008)

| Method | Path                              | Description                                  |
| ------ | --------------------------------- | -------------------------------------------- |
| GET    | `/api/reports/daily-summary`      | Daily productivity summary grouped by packer |
| GET    | `/api/reports/packer-history`     | Per-session history for a specific packer    |
| GET    | `/api/reports/packers`            | Distinct packer name list                    |
| GET    | `/api/reports/date-range-summary` | Multi-day aggregate summary                  |

**Query Parameter Validation:**

- `daily-summary`: `{ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }`
- `packer-history`: `{ packerName: z.string().min(1), startDate: z.string().optional(), endDate: z.string().optional() }`
- `date-range-summary`: `{ startDate: z.string().optional(), endDate: z.string().optional() }`

**Production Enhancement:** Report queries use the repository layer instead of raw `db.prepare()` calls in routes. A dedicated `ReportRepository` or query methods on the existing `SessionRepository` encapsulate the SQL.

### 2.5 Log Endpoints (feat-009, feat-010, feat-011)

| Method | Path                 | Description                                                |
| ------ | -------------------- | ---------------------------------------------------------- |
| POST   | `/api/logs/api`      | Store frontend API call performance log                    |
| GET    | `/api/logs/api`      | Retrieve API logs with date/station filters and pagination |
| POST   | `/api/logs/activity` | Store frontend activity log                                |
| GET    | `/api/logs/activity` | Retrieve activity logs with multi-dimensional filters      |

**Request Validation:**

- POST `/api/logs/api`:

```
{
  timestamp: z.string().optional(),
  stationId: z.string().optional(),
  userName: z.string().nullable().optional(),
  endpoint: z.string().min(1),
  method: z.string().min(1),
  statusCode: z.number().int().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  requestPayload: z.any().optional(),
  responseData: z.any().optional(),
  errorMessage: z.string().nullable().optional()
}
```

- GET `/api/logs/api`:

```
{
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  stationId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(10000).default(1000),
  offset: z.coerce.number().int().min(0).default(0)
}
```

- POST `/api/logs/activity`:

```
{
  username: z.string().min(1),
  station_id: z.string().optional(),
  log_type: z.string().optional(),
  action: z.string().optional(),
  data: z.string().nullable().optional(),
  session_id: z.string().nullable().optional(),
  timestamp: z.string().optional()
}
```

**Production Enhancement:** All log queries go through the `ActivityRepository` rather than constructing raw SQL in the route handler.

### 2.6 Error Reporting Endpoint (feat-012)

| Method | Path            | Description                             |
| ------ | --------------- | --------------------------------------- |
| POST   | `/report-issue` | Frontend error report with notification |

**Request Validation:**

```
{
  source: z.string().min(1),
  workstation: z.string().optional(),
  user: z.string().optional(),
  errorMessage: z.string().min(1),
  errorDetails: z.any().optional(),
  stackTrace: z.string().optional(),
  url: z.string().optional(),
  userAgent: z.string().optional()
}
```

**Production Enhancement (addresses known issue):** Error reports are now **persisted to the database** via a new `ErrorReports` table and `ErrorReportRepository`, not just logged to console. The `ErrorReportService` handles:

1. Persisting the error report to the database.
2. Attempting to send an FCM notification.
3. Returning a consolidated response indicating persistence and notification status.

### 2.7 Azure AD Token Endpoint (feat-013)

| Method | Path               | Description                                         |
| ------ | ------------------ | --------------------------------------------------- |
| GET    | `/api/azure-token` | Fetch cached Azure AD access token for frontend use |

**Production Enhancement:** This endpoint is guarded by an internal-only middleware or network policy. The token is never returned raw to external clients -- only to authenticated frontend sessions making proxied API calls.

### 2.8 MES API Proxy (feat-014)

| Method | Path              | Description                                                                            |
| ------ | ----------------- | -------------------------------------------------------------------------------------- |
| ALL    | `/api/services/*` | Proxy all methods to external MES API with Bearer token and subscription key injection |

**Production Enhancement:** Replace raw `https.request` with a proper HTTP client (e.g., `undici` or `node-fetch`) with:

- Configurable timeout (default 30s).
- Retry logic for transient failures (503, network errors) with exponential backoff.
- Request/response logging for audit trail.
- Circuit breaker pattern to prevent cascading failures when MES API is down.
- FCM project ID read from `FCM_PROJECT_ID` environment variable instead of hardcoded value.

---

## 3. Socket.IO Event Architecture

### 3.1 Server Initialization (feat-200)

The Socket.IO server attaches to the same HTTP server as Express, sharing port 3002. In production:

- CORS is restricted to known frontend origins (coordinated with design-security).
- The Socket.IO adapter is configured to use **Redis adapter** (`@socket.io/redis-adapter`) for multi-pod horizontal scaling.
- Connection authentication middleware validates that connecting clients present a valid session token.

### 3.2 Event Contracts

All events are formally documented with typed schemas. Event name constants are defined in `server/websocket/events.js` and shared with the frontend packages via `packages/shared/src/websocket/`.

#### Client-to-Server Events

| Event                 | Payload Schema                                                                                                       | Handler                    | Description                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------- |
| `register-station`    | `{ stationId: string, currentUser: string, userRole: string, computerName?: string }`                                | `handleRegisterStation`    | Register a station with user context; creates DB session for packers |
| `station-status`      | `{ stationId?: string, status: string, itemsPacked: number, boxesPacked: number, picklistsLoaded?: number, ...any }` | `handleStationStatus`      | Update station metrics and status; calculates items/min              |
| `request-help`        | `{ message: string }`                                                                                                | `handleRequestHelp`        | Packer requests help; sets needsHelp flag and broadcasts             |
| `clear-help`          | `{ username: string }`                                                                                               | `handleClearHelp`          | Supervisor clears a help request                                     |
| `maintenance`         | `{ stationId: string, maintenance: boolean }`                                                                        | `handleMaintenance`        | Toggle maintenance status on a station                               |
| `out-of-work`         | `{ stationId: string, outOfWork: boolean }`                                                                          | `handleOutOfWork`          | Toggle out-of-work/needs-work status                                 |
| `supervisor-message`  | `{ username: string, message: string, from: string, timestamp: string }`                                             | `handleSupervisorMessage`  | Supervisor sends direct message to a packer                          |
| `acknowledge-message` | `{ stationId: string }`                                                                                              | `handleAcknowledgeMessage` | Packer acknowledges receipt of supervisor message                    |
| `get-all-stations`    | (none)                                                                                                               | `handleGetAllStations`     | Request current state of all stations                                |
| `get-all-sessions`    | (none)                                                                                                               | `handleGetAllSessions`     | Backward-compatible alias for get-all-stations                       |

#### Server-to-Client Events

| Event                | Payload                                       | Description                                                           |
| -------------------- | --------------------------------------------- | --------------------------------------------------------------------- |
| `station-update`     | `StationData[]`                               | Full station state array broadcast to all clients on any state change |
| `help-request`       | `{ stationId, username, message, timestamp }` | Targeted help request notification                                    |
| `supervisor-message` | `{ from, message, timestamp }`                | Direct message sent to a specific packer socket                       |
| `login-blocked`      | `{ message, existingStationId }`              | Sent when a packer attempts multi-login                               |
| `error`              | `{ message }`                                 | Error notification to the connecting client                           |

#### Server-to-Client Error Events

All handler errors emit an `error` event to the originating socket with a sanitized error message (no stack traces in production).

### 3.3 WebSocket Payload Validation

Every client-to-server event payload is validated using Zod schemas defined in `server/websocket/schemas.js`. Invalid payloads emit an `error` event back to the client with a validation error message. This addresses the known issue of undocumented event contracts.

---

## 4. Middleware Pipeline

The Express middleware pipeline is ordered as follows:

```
1. request-logger          (structured request/response logging with correlation ID)
2. express.json()          (body parsing with size limit: 1MB)
3. cors                    (allowlisted origins, configurable via CORS_ORIGINS env var)
4. rate-limit (global)     (100 requests per 15 min per IP on /api/* routes)
5. [route-specific]        (auth rate-limit, user-creation rate-limit applied per-route)
6. validate                (Zod schema validation middleware, applied per-route)
7. route handlers          (thin handlers calling service layer)
8. error-handler           (centralized error catching and structured error response)
```

### 4.1 CORS Middleware (feat-002)

**Production change:** Replace the permissive `Access-Control-Allow-Origin: *` with an allowlist of known frontend domains. The list is configured via the `CORS_ORIGINS` environment variable (comma-separated). In development, `*` remains as a fallback when the variable is not set.

### 4.2 Error Handler Middleware (feat-002)

The production error handler:

- Distinguishes between operational errors (expected, user-facing) and programmer errors (unexpected).
- Logs programmer errors with full stack traces to structured logs.
- Returns a sanitized error response to the client (no stack traces, no internal details).
- Attaches a correlation ID from the request logger for traceability.
- For 5xx errors, optionally sends an alert notification via the notification service.

### 4.3 Request Validation Middleware

A generic `validate(schema, source)` middleware factory that takes a Zod schema and a request property (`body`, `query`, `params`) and returns a middleware function. On validation failure, it returns a 400 response with structured validation error details.

```javascript
// Usage in route:
router.post('/login', validate(loginSchema, 'body'), async (req, res) => { ... });
router.get('/daily-summary', validate(dailySummaryQuerySchema, 'query'), async (req, res) => { ... });
```

### 4.4 Request Logger Middleware

Every request is assigned a unique correlation ID (`X-Correlation-ID` header or generated UUID). The middleware logs:

- Request: method, URL, correlation ID, client IP, user agent.
- Response: status code, duration, correlation ID.

Logs are emitted in structured JSON format for ingestion by observability tools (coordinated with design-infrastructure).

---

## 5. Service Layer Patterns

### 5.1 UserService (feat-300)

Wraps the `UserRepository` with business logic:

- `authenticate(username)` -- lookup by username, return user or null.
- `createUser(data)` -- validate uniqueness, create, return ID.
- `updateUser(id, data)` -- verify existence, update fields.
- `deleteUser(id)` -- delete by ID.
- `getAllUsers()`, `getUsersByRole(role)` -- list queries.
- `validateUserData(data)` -- field validation (to be replaced by Zod schemas at route level).

**Production enhancement:** Error handling uses typed error classes (`NotFoundError`, `ConflictError`) instead of returning null/false. The route handler maps these to appropriate HTTP status codes.

### 5.2 SessionService (feat-310)

Manages the work session lifecycle:

- `startSession(userId, packerName, stationId, role)` -- creates session record and initial status log.
- `closeSession(sessionId, itemsPacked, boxesPacked)` -- calculates time tracking via `TimeTrackingService`, saves final metrics.
- `saveSnapshot(...)` -- periodic snapshot of packer productivity.
- `getUnclosedSessions()` / `closeUnclosedSession(id)` -- cleanup on server restart.
- `getCurrentTimeTracking(sessionId)` -- real-time time breakdown for active sessions.

**Production enhancement:** On server startup, unclosed sessions from previous runs are detected and closed with a `closedReason: 'server-restart'` marker, ensuring accurate reporting.

### 5.3 TimeTrackingService (feat-320)

Calculates session time breakdowns from status log transitions:

- Parses timestamps across SQLite string format, PostgreSQL Date objects, and Azure SQL datetime types.
- Accumulates time by status category: `active`, `maintenance`, `needs-work`.
- Provides both final (session close) and real-time (heartbeat) calculations.

**No structural changes needed.** The service is well-designed. The only production enhancement is adding validation that status log timestamps are monotonically increasing, with a warning log if not.

### 5.4 NotificationService (feat-400, feat-410)

Dispatches Firebase Cloud Messaging notifications:

- `sendNotification(title, body, topicOrToken)` -- core send method.
- Template methods: `notifyItemScanned`, `notifyBoxClosed`, `notifyStatusChange`, `notifySessionEvent`.

**Production enhancements:**

1. **FCM project ID from environment:** Replace hardcoded `packing-app-b4806` with `process.env.FCM_PROJECT_ID`.
2. **Retry with backoff:** On transient FCM failures (429, 500, 503), retry up to 3 times with exponential backoff.
3. **Dead letter logging:** Failed notifications after retries are logged to the database for later inspection.
4. **Notification queue:** For high-throughput scenarios, batch notifications using a simple in-memory queue with flush interval (future: Redis-based queue).
5. **Replace raw `https.request`** with a proper HTTP client for better error handling and testability.

### 5.5 StationStateService (NEW)

**Addresses known issue: in-memory station state lost on pod restart.**

The POC stores all station state in a `Map()` within the `SocketHandlers` class. This is lost on pod restart and prevents horizontal scaling.

The production design introduces a `StationStateService` that provides the same `Map`-like interface but is backed by **Redis**:

```javascript
class StationStateService {
  constructor(redisClient) { ... }
  async get(stationId) { ... }
  async set(stationId, stationData) { ... }
  async delete(stationId) { ... }
  async getAll() { ... }
  async findByUsername(username) { ... }
  async findBySocketId(socketId) { ... }
}
```

**Design decisions:**

- Each station is stored as a Redis hash under key `station:{stationId}`.
- A Redis set `stations:active` maintains the list of active station IDs for efficient `getAll()`.
- Station data has a TTL of 24 hours (auto-cleanup for abandoned stations).
- The `SocketHandlers` class receives the `StationStateService` via dependency injection instead of maintaining its own `Map`.
- For the Socket.IO Redis adapter, the same Redis instance is reused.

**Fallback:** If Redis is unavailable (e.g., local development), the service falls back to an in-memory `Map` with a warning log. This preserves the POC developer experience.

### 5.6 ErrorReportService (NEW)

**Addresses known issue: error reports not persisted to database.**

```javascript
class ErrorReportService {
  constructor(errorReportRepository, notificationService) { ... }
  async reportError(reportData) {
    // 1. Persist to ErrorReports table
    const reportId = await this.errorReportRepository.create(reportData);
    // 2. Attempt FCM notification
    let notificationSent = false;
    try {
      notificationSent = await this.notificationService.sendNotification(...);
    } catch (e) { /* log but don't fail */ }
    // 3. Return result
    return { reportId, notificationSent };
  }
}
```

The new `ErrorReports` database entity stores: `id`, `timestamp`, `source`, `workstation`, `user`, `error_message`, `error_details` (JSON), `stack_trace`, `url`, `user_agent`, `notification_sent`, `created_at`.

---

## 6. Error Handling Strategy

### 6.1 Typed Error Classes

```javascript
class AppError extends Error {
  constructor(message, statusCode, code) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
  }
}

class NotFoundError extends AppError {
  constructor(msg) {
    super(msg, 404, 'NOT_FOUND');
  }
}
class ConflictError extends AppError {
  constructor(msg) {
    super(msg, 409, 'CONFLICT');
  }
}
class ValidationError extends AppError {
  constructor(msg) {
    super(msg, 400, 'VALIDATION_ERROR');
  }
}
class UnauthorizedError extends AppError {
  constructor(msg) {
    super(msg, 401, 'UNAUTHORIZED');
  }
}
class ServiceUnavailableError extends AppError {
  constructor(msg) {
    super(msg, 503, 'SERVICE_UNAVAILABLE');
  }
}
```

### 6.2 Error Response Format

All error responses follow a consistent shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Username is required",
    "details": [{ "field": "username", "message": "Required" }],
    "correlationId": "abc-123-def"
  }
}
```

### 6.3 Error Handling Layers

1. **Route level:** Validation middleware catches bad input before handler execution.
2. **Service level:** Services throw typed errors (`NotFoundError`, `ConflictError`).
3. **Middleware level:** The centralized error handler catches all errors, logs them, and returns structured responses.
4. **WebSocket level:** Socket event handlers wrap all logic in try/catch, emitting `error` events to the originating socket.
5. **Process level:** `process.on('uncaughtException')` and `process.on('unhandledRejection')` log the error and initiate a graceful shutdown.

### 6.4 Graceful Shutdown

On SIGTERM/SIGINT:

1. Stop accepting new connections.
2. Close all Socket.IO connections with a `server-shutdown` event.
3. Close unclosed sessions (save final metrics).
4. Close the database connection pool.
5. Close the Redis connection.
6. Exit process.

---

## 7. Station State Persistence Approach

### 7.1 Problem Statement

The POC stores all station state in a JavaScript `Map` (`this.stationData`). This means:

- On pod restart, all station state is lost.
- Horizontal scaling is impossible because each pod has its own state.
- There is no audit trail of station state transitions.

### 7.2 Solution: Redis-Backed Station State

**Architecture:**

```
[Pod 1: Express + Socket.IO] ---> [Redis] <--- [Pod 2: Express + Socket.IO]
        |                            |                    |
        +--- Redis Adapter ----------+--------------------+
        (Socket.IO event sync)
```

**Data Model in Redis:**

```
station:{stationId}  (Hash)
  - stationId
  - username
  - first_name
  - last_name
  - currentUser
  - userRole
  - computerName
  - status
  - itemsPacked
  - boxesPacked
  - picklistsLoaded
  - itemsPerMin
  - login_time
  - loginTimeMs
  - lastActivity
  - socketId
  - needsHelp
  - helpMessage
  - helpTimestamp
  - hasUnreadMessage
  - activeTime
  - maintenanceTime
  - outOfWorkTime

stations:active  (Set)
  - stationId1
  - stationId2
  - ...
```

**TTL:** 24 hours per station hash (auto-cleanup).

**Socket.IO Redis Adapter:** Ensures that `io.emit('station-update', ...)` broadcasts reach clients connected to any pod in the cluster.

### 7.3 Broadcast Optimization

In the POC, every state change broadcasts the entire station array to all clients via `io.emit('station-update', Array.from(this.stationData.values()))`. This is retained for simplicity and backward compatibility, but with production enhancements:

1. **Selective broadcast:** Each broadcast includes a `changeType` field (`register`, `status-update`, `disconnect`, etc.) so clients can optimize re-rendering.
2. **Debouncing:** Rapid successive updates to the same station within 100ms are coalesced into a single broadcast.
3. **Compression:** Socket.IO per-message compression is enabled for station-update payloads exceeding 1KB.

---

## 8. Notification Service Design

### 8.1 Architecture

```
[Event Trigger] --> NotificationService --> FcmTokenService --> Google OAuth
                         |                                         |
                         +-- sendNotification() -------> FCM HTTP v1 API
                         |
                         +-- notifyItemScanned()
                         +-- notifyBoxClosed()
                         +-- notifyStatusChange()
                         +-- notifySessionEvent()
```

### 8.2 FCM Token Lifecycle

The `FcmTokenService` manages Google OAuth tokens:

1. Creates a JWT signed with the Firebase service account private key (RS256).
2. Exchanges the JWT for an access token via `oauth2.googleapis.com/token`.
3. Caches the token for 55 minutes (tokens are valid for 60 minutes).
4. On expiry, transparently refreshes before the next notification send.

### 8.3 Production Enhancements

1. **Environment-based FCM project ID:** `FCM_PROJECT_ID` env var replaces the hardcoded `packing-app-b4806`.
2. **Retry with exponential backoff:** Transient FCM failures (HTTP 429, 500, 503) trigger up to 3 retries with 1s, 2s, 4s delays.
3. **Dead letter persistence:** Notifications that fail after all retries are logged to the `NotificationFailures` table for manual review.
4. **Topic and token routing:** The service determines whether the target is a topic (no `:` character) or device token (contains `:`) and routes accordingly.
5. **Notification batching:** For burst scenarios (e.g., many simultaneous status changes), notifications can be batched in a 500ms window using a simple in-memory queue.
6. **Service account from environment:** The Firebase service account key is loaded from a Kubernetes secret mounted as a file or from `FCM_SERVICE_ACCOUNT_JSON` environment variable, rather than a file path hardcoded in the bootstrap.

### 8.4 Notification Templates (feat-410)

The template methods (`notifyItemScanned`, `notifyBoxClosed`, `notifyStatusChange`, `notifySessionEvent`) provide structured notification payloads with consistent formatting. In production, these templates are defined as data-driven configurations that can be updated without code changes:

```javascript
const NOTIFICATION_TEMPLATES = {
  'item-scanned': { title: 'Item Scanned', body: 'Item {itemNumber} scanned at {stationId}' },
  'box-closed': {
    title: 'Box Closed',
    body: 'Box #{boxNumber} closed with {itemCount} items at {stationId}',
  },
  'status-change': { title: 'Status Update', body: '{stationId} ({packerName}) {statusMessage}' },
  'session-event': { title: 'Session Event', body: '{packerName} {eventMessage}' },
};
```

---

## 9. Cross-Domain Dependencies

### 9.1 Data Domain (design-data)

- Backend services depend on repository interfaces defined by the data domain.
- The new `ErrorReports` entity and `ErrorReportRepository` must be coordinated with the data schema design.
- The `StationStateService` Redis data model should be documented in the data domain.
- Database connection pooling configuration (max connections, timeouts) should be aligned with infrastructure capacity.

### 9.2 Frontend Domain (design-frontend)

- REST API contracts (request/response schemas) defined here are the source of truth for frontend API clients.
- Socket.IO event contracts (event names, payload schemas) are shared via `packages/shared/src/websocket/`.
- The `station-update` broadcast payload shape must be agreed upon between backend and frontend.
- Error response format (`{ error: { code, message, details, correlationId } }`) is consumed by frontend error handling.

### 9.3 Security Domain (design-security)

- CORS origin allowlist configuration.
- Rate limiting thresholds and windowing.
- Azure AD token proxy access controls.
- Socket.IO connection authentication middleware.
- Service account credential management (Kubernetes secrets).

### 9.4 Infrastructure Domain (design-infrastructure)

- Health check endpoint contract for Kubernetes probes.
- Redis deployment (single instance for dev, Redis Sentinel or Azure Cache for Redis in production).
- Structured logging format for log aggregation.
- Graceful shutdown handling for pod termination.
- Resource limits and horizontal pod autoscaling triggers.
- Socket.IO sticky sessions or Redis adapter configuration for load balancing.

---

## 10. Summary of Production Enhancements Over POC

| Area               | POC Behavior                    | Production Enhancement                                  |
| ------------------ | ------------------------------- | ------------------------------------------------------- |
| CORS               | Allow all origins (`*`)         | Allowlisted origins via `CORS_ORIGINS` env var          |
| Station state      | In-memory `Map`                 | Redis-backed with TTL and multi-pod support             |
| Error reports      | Console.log only                | Persisted to `ErrorReports` database table              |
| WebSocket events   | Undocumented contracts          | Zod-validated schemas for all events                    |
| Request validation | Manual/inconsistent             | Zod schemas on all REST endpoints                       |
| Error handling     | `res.status(500).json({error})` | Typed errors, centralized handler, correlation IDs      |
| FCM project ID     | Hardcoded                       | `FCM_PROJECT_ID` environment variable                   |
| MES proxy          | Raw `https.request`             | Proper HTTP client with timeout, retry, circuit breaker |
| Notifications      | Fire-and-forget                 | Retry with backoff, dead letter persistence             |
| Logging            | `console.log/error`             | Structured JSON logging with correlation IDs            |
| Shutdown           | None                            | Graceful shutdown with session cleanup                  |
| Socket.IO scaling  | Single-pod only                 | Redis adapter for multi-pod broadcasting                |
