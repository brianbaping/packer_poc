# Security Architecture Design

## Overview

This document defines the production security architecture for the is-packer-poc warehouse packing management system. The POC uses username-only authentication with no password verification, permissive CORS (`*`), no authorization middleware, unauthenticated WebSocket connections, hardcoded FCM project IDs, and secrets loaded directly from environment variables without validation. The production design addresses each of these gaps while remaining pragmatic for a warehouse environment with shared workstations and limited IT support.

---

## 1. Authentication Architecture

### 1.1 Login Flow

The POC authenticates by username lookup alone (no password). Production introduces password-based authentication with JWT session tokens.

**Login sequence:**

1. Client sends `POST /auth/login` with `{ username, password, workstationId }`.
2. The `AuthenticationService` validates input against a Zod schema.
3. The service looks up the user by username via `UserRepository.findByUsername()`.
4. If the user exists, bcrypt compares the submitted password against the stored `password_hash`.
5. On success, the service generates a JWT access token (short-lived, 15 minutes) and a refresh token (longer-lived, 8 hours -- one shift).
6. The refresh token is stored in the database (`RefreshTokens` table) tied to the user ID, device/workstation, and expiry.
7. Both tokens are returned to the client. The access token is sent in the response body; the refresh token is set as an HttpOnly, Secure, SameSite=Strict cookie.
8. On failure, a generic "Invalid credentials" message is returned (never reveal whether the username or password was wrong). The failed attempt is logged to the audit log.

**Why bcrypt:** bcrypt is well-suited for this workload. The warehouse has a small user population (tens, not millions), so the computational cost of bcrypt (cost factor 12) is negligible. It provides built-in salting and is resistant to rainbow table attacks.

**Why JWT:** Warehouse stations need stateless authentication that works across load-balanced pods. JWTs avoid server-side session lookups on every request while still allowing revocation via refresh token invalidation.

### 1.2 JWT Token Design

**Access Token Claims:**

```json
{
  "sub": "<user-id>",
  "username": "<username>",
  "roles": ["packer"],
  "workstationId": "WS-01",
  "iat": 1700000000,
  "exp": 1700000900,
  "iss": "is-packer-api",
  "aud": "is-packer-client"
}
```

- **Signing algorithm:** HS256 using a 256-bit secret from configuration (not hardcoded).
- **Access token TTL:** 15 minutes. Short enough to limit damage from token theft; long enough to avoid constant refresh during active packing.
- **Refresh token TTL:** 8 hours. Aligned to a warehouse shift. Packers log in once per shift.

### 1.3 Token Refresh Flow

1. Client sends `POST /auth/refresh` with the refresh token cookie.
2. Server validates the refresh token exists in the `RefreshTokens` table and is not expired or revoked.
3. Server issues a new access token and optionally rotates the refresh token.
4. On rotation, the old refresh token is invalidated immediately to prevent reuse.

### 1.4 Logout

1. Client sends `POST /auth/logout`.
2. Server deletes the refresh token from the database.
3. Server clears the refresh token cookie.
4. Access tokens continue to work until their short TTL expires (15 minutes), which is acceptable given the low risk profile.

### 1.5 Password Management

- Passwords are hashed with `bcrypt` (cost factor 12) before storage. Plaintext passwords are never persisted.
- The `Users` table gains a `password_hash` column (VARCHAR 72, the max bcrypt output length).
- The existing `password` column is dropped after migration.
- Password requirements: minimum 6 characters. No complexity rules -- warehouse workers need simple, memorable passwords. Supervisors may use stronger passwords per organizational policy.
- A password reset flow is provided via the supervisor admin panel (supervisor sets a temporary password; user is not forced to change on next login to keep the warehouse flow simple).

---

## 2. Authorization Model

### 2.1 Role Definitions

The system defines three roles, matching the POC's implicit role model:

| Role         | Description                   | Capabilities                                                                       |
| ------------ | ----------------------------- | ---------------------------------------------------------------------------------- |
| `packer`     | Warehouse packer at a station | View own session, scan items, manage boxes, request help                           |
| `supervisor` | Floor supervisor              | View all stations, respond to help, send messages, view reports, manage users      |
| `admin`      | System administrator          | All supervisor capabilities plus user CRUD, system configuration, audit log access |

Roles are stored as a comma-separated string in the `Users` table (matching the POC schema). A user may have multiple roles (e.g., `supervisor,admin`).

### 2.2 Authorization Middleware

A new `authorize` middleware function is introduced that runs after JWT authentication:

```
authorize(...allowedRoles) => (req, res, next)
```

**How it works:**

1. Extracts `roles` from the decoded JWT payload (already set by the `authenticate` middleware).
2. Checks if any of the user's roles are in the `allowedRoles` array.
3. If authorized, calls `next()`. If not, returns `403 Forbidden`.

**Route protection matrix:**

| Route                   | Required Role(s)             |
| ----------------------- | ---------------------------- |
| `POST /auth/login`      | Public (rate-limited)        |
| `POST /auth/refresh`    | Public (valid refresh token) |
| `POST /auth/logout`     | Any authenticated            |
| `GET /api/users`        | supervisor, admin            |
| `POST /api/users`       | admin                        |
| `PUT /api/users/:id`    | admin                        |
| `DELETE /api/users/:id` | admin                        |
| `GET /api/reports/*`    | supervisor, admin            |
| `GET /api/logs/*`       | supervisor, admin            |
| `POST /api/logs`        | packer, supervisor, admin    |
| `GET /api/azure-token`  | Any authenticated            |
| `ALL /api/services/*`   | Any authenticated            |
| `POST /report-issue`    | Any authenticated            |
| `GET /health/*`         | Public                       |

### 2.3 Resource-Level Authorization

Beyond role checks, specific resource constraints apply:

- Packers can only access their own session data via the WebSocket (enforced by matching `socket.userId` against requested data).
- Supervisors can view all stations and sessions but cannot modify other supervisors' data.
- User deletion is restricted to admin role only and cannot be performed on the requesting user's own account.

---

## 3. CORS Policy Design

### 3.1 Current Problem

The POC sets `Access-Control-Allow-Origin: *`, allowing any domain to make cross-origin requests to the API.

### 3.2 Production Design

CORS origins are loaded from configuration (Azure App Configuration or environment variable `CORS_ALLOWED_ORIGINS`) as a comma-separated list.

```
CORS_ALLOWED_ORIGINS=https://packer.warehouse.example.com,https://supervisor.warehouse.example.com
```

**Implementation:**

- Use the `cors` npm package instead of the custom middleware.
- The `origin` option is set to a validation function that checks the request origin against the configured allowlist.
- For development, a separate `CORS_ALLOWED_ORIGINS` value includes `http://localhost:5173` and `http://localhost:5174`.
- Credentials are supported (`credentials: true`) to allow HttpOnly cookie-based refresh tokens.
- Allowed methods: `GET, POST, PUT, DELETE, OPTIONS`.
- Allowed headers: `Content-Type, Authorization`.
- The `organization` custom header from the POC is removed (it was not used for security and is not needed in production).

**Socket.IO CORS:** The Socket.IO server configuration mirrors the HTTP CORS policy, using the same origin allowlist instead of `origin: '*'`.

---

## 4. Secrets Management

### 4.1 Current Problem

The POC reads secrets directly from environment variables and loads Firebase credentials from a JSON file on disk (`firebase-admin-key.json`).

### 4.2 Production Design

A tiered secrets management approach:

**Tier 1 -- Azure Key Vault (preferred):**

- Sensitive secrets (Azure AD client secret, database password, JWT signing key, Firebase service account private key) are stored in Azure Key Vault.
- The application uses Managed Identity (when running in AKS) to authenticate to Key Vault without storing Key Vault credentials.
- On startup, the `SecretsManager` service fetches secrets from Key Vault and injects them into the configuration service.

**Tier 2 -- Kubernetes Secrets (fallback):**

- For environments without Key Vault access, secrets are injected via Kubernetes Secrets mounted as environment variables.
- Kubernetes Secrets are encrypted at rest in etcd.

**Tier 3 -- Environment Variables (development only):**

- For local development, `.env` files are used (already supported by the POC's dotenv integration).
- `.env` files are in `.gitignore` and never committed.

**Firebase Service Account Key:**

- The JSON key file is eliminated. Instead, the service account JSON is stored as a single secret in Key Vault (or as a Kubernetes Secret) and parsed at startup.
- The `FCM_SERVICE_ACCOUNT_JSON` environment variable replaces `firebase-admin-key.json`.

**JWT Signing Key:**

- A new secret `JWT_SECRET` (minimum 256 bits, generated via `crypto.randomBytes(32).toString('hex')`).
- Stored in Key Vault and rotated quarterly.

**Configuration values that are NOT secrets** (e.g., database host, port, table naming convention) remain in Azure App Configuration or environment variables.

### 4.3 Secret Rotation

- Azure AD client secrets are rotated via Azure AD's certificate/secret rotation; the application re-reads on error and retries.
- JWT signing keys support dual-key verification during rotation (accept tokens signed by both old and new keys for a transition window).
- The `SecretsManager` supports a `refreshSecrets()` method that can be called without restarting the pod.

---

## 5. Azure AD Integration Security

### 5.1 Current State

The POC's `AzureADTokenService` correctly implements client credentials flow with caching. The proxy endpoint at `/api/azure-token` returns the raw access token to the frontend.

### 5.2 Production Hardening

- **Restrict token proxy access:** The `/api/azure-token` endpoint requires JWT authentication. Only authenticated users can obtain Azure AD tokens.
- **Scope validation:** The Azure AD token is requested with the minimum required scope for MES API access. The scope is configured via Azure App Configuration, not hardcoded.
- **Token not exposed in response body:** Instead of returning the Azure AD token directly to the frontend, the MES proxy endpoint (`/api/services/*`) handles all downstream API calls. The frontend never needs the raw Azure AD token. The `/api/azure-token` endpoint is removed in production; all external API calls go through the server-side proxy.
- **Certificate-based authentication (future):** Plan for migrating from client secret to certificate-based authentication for Azure AD. This eliminates the client secret rotation burden.
- **Error handling:** On Azure AD token fetch failure, the service retries with exponential backoff (max 3 attempts) before returning an error to the caller.

---

## 6. FCM Credentials Handling

### 6.1 Current Problem

- The FCM project ID is hardcoded as `packing-app-b4806` in `notification.service.js`.
- The Firebase service account key is loaded from a JSON file on disk.

### 6.2 Production Design

- **FCM project ID** is moved to configuration: `FCM_PROJECT_ID` environment variable or Azure App Configuration key `fcm:projectId`.
- **Firebase service account JSON** is stored in Azure Key Vault (or Kubernetes Secret) as described in section 4.
- **FCM topic** is loaded from configuration (`FCM_TOPIC` environment variable) instead of a separate JSON config file.
- The `NotificationService._sendFcmRequest()` method uses the configured project ID dynamically: `path: /v1/projects/${this.projectId}/messages:send`.
- **Private key validation:** On startup, the `FcmTokenService` validates that the private key can be parsed (catches common issues like newline encoding problems in environment variables).

---

## 7. Rate Limiting Strategy

### 7.1 Current State

The POC has a well-structured rate limiting setup with three tiers (auth: 5/15min, user creation: 10/1hr, general API: 100/15min). The POC skips rate limiting in test environments.

### 7.2 Production Enhancements

- **Redis-backed store:** In production with multiple pods, `express-rate-limit` uses an in-memory store by default, meaning rate limits are per-pod. Production uses a Redis-backed store (`rate-limit-redis`) to share rate limit counters across pods.
- **Rate limit tiers remain the same** as the POC -- they are well-calibrated for a warehouse application:
  - Auth: 5 attempts per 15 minutes per IP
  - User creation: 10 per hour per IP
  - General API: 100 per 15 minutes per IP
- **Additional rate limiters:**
  - Token refresh: 10 per 15 minutes per IP (prevents refresh token abuse)
  - Report issue: 20 per 15 minutes per IP (prevents notification spam)
- **Rate limit headers** are returned via standard `RateLimit-*` headers (already enabled in POC).
- **IP extraction:** In production behind a load balancer/nginx, configure `trust proxy` on Express to correctly extract client IPs from `X-Forwarded-For`.

---

## 8. Input Validation Framework

### 8.1 Current State

The POC performs minimal ad-hoc validation (checking for `!username` in the login route, basic field presence checks in user routes). There is no consistent validation framework.

### 8.2 Production Design

All request input is validated using **Zod** schemas before reaching route handlers.

**Validation middleware pattern:**

```javascript
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse({ body: req.body, query: req.query, params: req.params });
  if (!result.success) {
    return res.status(400).json({ error: 'Validation failed', details: result.error.issues });
  }
  req.validated = result.data;
  next();
};
```

**Schemas per endpoint:**

| Endpoint                   | Validated Fields                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login`         | `body.username` (string, 1-255 chars, trimmed), `body.password` (string, 6-128 chars), `body.workstationId` (string, optional, max 50 chars)                                                       |
| `POST /auth/refresh`       | Cookie-based, validated internally                                                                                                                                                                 |
| `POST /api/users`          | `body.username` (string, 1-255), `body.password` (string, 6-128), `body.first_name` (string, optional, max 100), `body.last_name` (string, optional, max 100), `body.roles` (array of enum values) |
| `PUT /api/users/:id`       | `params.userId` (integer, positive), same body as POST (password optional)                                                                                                                         |
| `DELETE /api/users/:id`    | `params.userId` (integer, positive)                                                                                                                                                                |
| `GET /api/reports/daily`   | `query.date` (ISO date string)                                                                                                                                                                     |
| `GET /api/reports/history` | `query.username` (string), `query.startDate` (ISO date), `query.endDate` (ISO date)                                                                                                                |
| `GET /api/logs/*`          | `query.startDate`, `query.endDate` (ISO dates), `query.station` (string, optional), `query.limit` (integer, 1-1000, default 100), `query.offset` (integer, min 0)                                  |
| `POST /report-issue`       | `body.source` (string, max 100), `body.workstation` (string, max 50), `body.user` (string, max 255), `body.errorMessage` (string, max 2000), `body.errorDetails` (object, optional)                |

**Why Zod over Joi:** Zod provides TypeScript-first inference (useful if migrating to TypeScript later), smaller bundle size, and simpler API. Both are acceptable; Zod is chosen for modern Node.js alignment.

**SQL injection prevention:** The POC already uses parameterized queries (`?` placeholders). This continues in production. The Zod validation layer provides defense-in-depth by rejecting unexpected input shapes before they reach the data layer.

---

## 9. Security Headers

### 9.1 Production Design

The `helmet` npm package is added to the Express middleware pipeline to set secure HTTP headers.

**Configuration:**

```javascript
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"], // Required for inline styles in React
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'wss:', 'ws:'], // WebSocket connections
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false, // May interfere with external API calls
    hsts: {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
    },
  })
);
```

**Headers set by Helmet:**

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 0` (deprecated but harmless)
- `Strict-Transport-Security` (HSTS)
- `Content-Security-Policy`
- `Referrer-Policy: no-referrer`
- `X-DNS-Prefetch-Control: off`
- `X-Permitted-Cross-Domain-Policies: none`

**Note:** TLS termination occurs at the ingress controller/nginx level, not in the Node.js application. Helmet's HSTS header instructs browsers to always use HTTPS.

---

## 10. WebSocket Authentication

### 10.1 Current Problem

The POC's Socket.IO server accepts any connection without authentication. The `register-station` event performs a username lookup but there is no token verification. Any client that can reach the WebSocket port can connect, listen to all station broadcasts, and emit events.

### 10.2 Production Design

**Connection-level authentication:**

Socket.IO supports a middleware that runs before the `connection` event:

```javascript
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) {
    return next(new Error('Authentication required'));
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.user = decoded;
    next();
  } catch (err) {
    next(new Error('Invalid token'));
  }
});
```

**How the frontend connects:**

1. After HTTP login, the frontend receives a JWT access token.
2. When establishing the Socket.IO connection, the token is passed in `socket.handshake.auth.token`.
3. The middleware verifies the JWT before allowing the connection.
4. On token expiry, the client reconnects with a refreshed token.

**Event-level authorization:**

- The `register-station` handler verifies that `socket.user.username` matches the `currentUser` in the event data (prevents impersonation).
- The `supervisor-message` event verifies that `socket.user.roles` includes `supervisor` or `admin`.
- The `clear-help` event verifies supervisor or admin role.
- Station status events verify that the emitting socket owns the station.

**Reconnection handling:**

- Socket.IO's built-in reconnection attempts use the original auth token. If the token has expired, the reconnection fails and the client must obtain a fresh token via the refresh endpoint before reconnecting.

---

## 11. Audit Logging

### 11.1 Design

A new `SecurityAuditLog` table captures security-relevant events.

**Schema:**

```sql
CREATE TABLE SecurityAuditLog (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp   TEXT NOT NULL DEFAULT (datetime('now')),
  event_type  TEXT NOT NULL,
  user_id     INTEGER,
  username    TEXT,
  ip_address  TEXT,
  user_agent  TEXT,
  details     TEXT,
  severity    TEXT NOT NULL DEFAULT 'info'
);

CREATE INDEX idx_audit_timestamp ON SecurityAuditLog(timestamp);
CREATE INDEX idx_audit_event_type ON SecurityAuditLog(event_type);
CREATE INDEX idx_audit_user_id ON SecurityAuditLog(user_id);
```

**Events logged:**

| Event Type                    | Severity | Trigger                            |
| ----------------------------- | -------- | ---------------------------------- |
| `auth.login.success`          | info     | Successful login                   |
| `auth.login.failure`          | warn     | Failed login attempt               |
| `auth.logout`                 | info     | User logout                        |
| `auth.token.refresh`          | info     | Token refresh                      |
| `auth.token.refresh.failure`  | warn     | Failed token refresh               |
| `auth.rate_limited`           | warn     | Rate limit exceeded                |
| `user.created`                | info     | New user created                   |
| `user.updated`                | info     | User modified                      |
| `user.deleted`                | warn     | User deleted                       |
| `user.password_changed`       | info     | Password changed                   |
| `authz.forbidden`             | warn     | Authorization denied               |
| `ws.connection.authenticated` | info     | WebSocket authenticated connection |
| `ws.connection.rejected`      | warn     | WebSocket connection rejected      |
| `ws.login_blocked`            | warn     | Duplicate packer login blocked     |

**Audit service interface:**

```javascript
class AuditService {
  async log(eventType, { userId, username, ipAddress, userAgent, details, severity })
  async query({ eventType, userId, startDate, endDate, severity, limit, offset })
}
```

**Retention:** Audit logs are retained for 90 days by default (configurable via `AUDIT_LOG_RETENTION_DAYS`). A scheduled job (or startup cleanup) purges records older than the retention period.

---

## 12. Additional Security Considerations

### 12.1 Request Body Size Limits

Express `json()` middleware is configured with a body size limit:

```javascript
app.use(express.json({ limit: '1mb' }));
```

This prevents denial-of-service via oversized request bodies. 1MB is generous for this application's payloads (which are typically a few KB).

### 12.2 Dependency Security

- Production dependencies are audited via `npm audit` in the CI/CD pipeline.
- The Docker image uses a specific Node.js LTS version pinned by digest (not `latest`).
- A `.npmrc` with `audit=true` and `fund=false` is included.

### 12.3 Error Response Sanitization

The production error handler does not leak stack traces or internal error details:

```javascript
function errorHandler(err, req, res, next) {
  auditService.log('error.unhandled', { details: err.message });
  const statusCode = err.statusCode || 500;
  const message = statusCode === 500 ? 'Internal server error' : err.message;
  res.status(statusCode).json({ error: message, timestamp: new Date().toISOString() });
}
```

In development mode (`NODE_ENV=development`), the full error message and stack are included.

### 12.4 Database Connection Security

- Azure SQL connections use TLS encryption (`encrypt: true`).
- Database credentials are managed through the secrets management tier (section 4).
- Connection strings are never logged.

---

## 13. Cross-Domain Coordination Requirements

### With design-backend

- Auth middleware (`authenticate`, `authorize`) must be integrated into the Express middleware pipeline before route handlers.
- Rate limiter placement: auth rate limiter on `/auth/login`, general rate limiter on `/api/*`.
- The JWT authenticate middleware must be applied to all `/api/*` routes and the proxy routes.

### With design-data

- The `Users` table needs a `password_hash` column (VARCHAR 72) and removal of the plaintext `password` column.
- A new `RefreshTokens` table is required (columns: `id`, `token`, `user_id`, `workstation_id`, `expires_at`, `created_at`, `revoked_at`).
- A new `SecurityAuditLog` table is required (schema in section 11).
- Index requirements for audit log queries by timestamp, event_type, and user_id.

### With design-frontend

- Frontend must store the JWT access token in memory (not localStorage) and pass it on each API request via the `Authorization: Bearer` header.
- Frontend must handle 401 responses by attempting token refresh, then retrying the original request.
- Frontend must pass the JWT token in `socket.handshake.auth.token` when establishing WebSocket connections.
- The CORS allowed origins must include the exact frontend deployment URLs.

### With design-infrastructure

- Azure Key Vault integration requires Managed Identity configuration in AKS.
- Redis is needed for shared rate limiting across pods (can use Azure Cache for Redis).
- TLS termination at the ingress controller level.
- Kubernetes Secrets for development/staging environments without Key Vault.
- Security scanning (Trivy or similar) in the CI/CD pipeline for container image vulnerabilities.
