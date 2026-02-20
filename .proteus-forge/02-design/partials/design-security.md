# Security Architecture Design -- IS Packer Production

## 1. Threat Model Summary

The IS Packer system is a warehouse packing management application deployed on Azure AKS. It serves two client applications (packer-app and supervisor-app) communicating with a Node.js/Express backend via REST and Socket.io WebSocket. The POC has **three CRITICAL, three HIGH, and one MEDIUM** security deficiency that must be addressed before production deployment.

### Attack Surface

| Surface | Current Risk | Threat |
|---------|-------------|--------|
| REST API (`/api/users`, `/api/logs`, `/api/reports`) | CRITICAL | No authentication -- any network client can CRUD users, read logs/reports |
| REST API (`/auth/login`) | HIGH | Username-only auth, no password verification, no JWT issuance |
| WebSocket (all events) | CRITICAL | No handshake auth, no per-event authorization -- any client can register stations, send supervisor messages, modify status |
| CORS | HIGH | `Access-Control-Allow-Origin: *` allows any origin to make credentialed requests |
| Credential Storage | HIGH | Firebase service account key stored as plaintext JSON file, Azure AD secrets in env vars without vault |
| HTTP/WS Session Binding | MEDIUM | HTTP login and WebSocket session are completely independent; no correlation |
| Error Responses | LOW | `error.message` exposed directly to clients, leaking internal details |

### Trust Boundaries

1. **Internet to Ingress**: K8s LoadBalancer / Ingress -- must enforce TLS termination.
2. **Client to API Server**: All REST and WebSocket traffic -- must be authenticated and authorized.
3. **API Server to Database**: Internal -- trusted via network policy but credentials must be injected securely.
4. **API Server to External APIs**: Azure AD-protected MES APIs -- already uses OAuth 2.0 client credentials flow (solid).

---

## 2. Authentication Architecture

### 2.1 Credential-Based Login (Replacing Workstation-Only Auth)

**POC State**: The `POST /auth/login` endpoint accepts `{ username, workstationId }` with no password. The `authenticate()` method in `UserService` simply looks up the user by username and returns the record.

**Production Design**:

- Login requires `{ username, password }`.
- Passwords are hashed with **bcrypt** (cost factor 12) at user creation time.
- The `authenticate()` method verifies the supplied password against the stored `password_hash` column using `bcrypt.compare()`.
- On successful authentication, the server issues a **JWT access token** (short-lived, 15 minutes) and a **JWT refresh token** (long-lived, 7 days).
- The refresh token is stored in the database (`PackerAppRefreshTokens` table) to enable server-side revocation.

### 2.2 JWT Token Design

**Access Token Claims**:
```json
{
  "sub": "<user_id>",
  "username": "<username>",
  "roles": ["packer"],
  "workstationId": "<workstation_id or null>",
  "iat": 1708000000,
  "exp": 1708000900,
  "iss": "is-packer-api",
  "aud": "is-packer-client"
}
```

**Refresh Token Claims**:
```json
{
  "sub": "<user_id>",
  "jti": "<unique_token_id>",
  "iat": 1708000000,
  "exp": 1708604800,
  "iss": "is-packer-api",
  "type": "refresh"
}
```

**Token Signing**: RS256 with a private key injected via Kubernetes Secret (`JWT_PRIVATE_KEY`). The public key is available for token verification (`JWT_PUBLIC_KEY`). Alternatively, HS256 with a `JWT_SECRET` of minimum 256-bit entropy can be used for simpler deployments, with RS256 preferred for production.

### 2.3 Authentication Endpoints

| Endpoint | Method | Description | Rate Limit |
|----------|--------|-------------|------------|
| `POST /auth/login` | POST | Login with username + password, returns access + refresh tokens | 5 per 15 min per IP |
| `POST /auth/refresh` | POST | Exchange refresh token for new access token | 10 per 15 min per IP |
| `POST /auth/logout` | POST | Revoke refresh token (requires valid access token) | 10 per 15 min per IP |
| `POST /auth/change-password` | POST | Change user password (requires valid access token + current password) | 3 per 15 min per IP |

### 2.4 Token Storage Strategy (Frontend)

- **Access Token**: Stored in memory (React context/state). Never persisted to localStorage or sessionStorage.
- **Refresh Token**: Stored as an **httpOnly, Secure, SameSite=Strict** cookie. This prevents XSS attacks from accessing the refresh token.
- **Token Refresh Flow**: When the access token expires (detected via 401 response or proactive expiry check), the frontend automatically calls `POST /auth/refresh` using the httpOnly cookie. If the refresh token is also expired, the user is redirected to login.

### 2.5 Password Policy

- Minimum 8 characters.
- Must contain at least one uppercase letter, one lowercase letter, and one digit.
- Passwords are validated at user creation and password change via a `passwordPolicy` validation schema (zod).
- Failed login attempts are tracked. After 5 consecutive failures, the account is locked for 15 minutes (implemented via the existing rate limiter + an `account_locked_until` column on the users table).

---

## 3. Authorization Architecture (RBAC)

### 3.1 Role Definitions

**POC State**: Roles exist as comma-separated strings in the `roles` column (`packer`, `supervisor`, `system_admin`) but are never checked. No middleware enforces role-based access.

**Production Design**:

Three roles with hierarchical permissions:

| Role | Description | Permissions |
|------|-------------|-------------|
| `packer` | Packing station operator | Register station, update own station status, request help, acknowledge messages, view own logs |
| `supervisor` | Floor supervisor | All packer permissions + view all stations, send messages, clear help, manage users (create packer accounts), view all logs/reports |
| `system_admin` | System administrator | All supervisor permissions + manage all users (including supervisors), delete users, change system configuration, view audit logs |

### 3.2 Role Storage (Database Schema Change)

Replace the comma-separated `roles` column with a proper many-to-many join table:

```sql
CREATE TABLE PackerAppRoles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,       -- 'packer', 'supervisor', 'system_admin'
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE PackerAppUserRoles (
    user_id INTEGER NOT NULL REFERENCES PackerAppUsers(id) ON DELETE CASCADE,
    role_id INTEGER NOT NULL REFERENCES PackerAppRoles(id) ON DELETE CASCADE,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    assigned_by INTEGER REFERENCES PackerAppUsers(id),
    PRIMARY KEY (user_id, role_id)
);
```

Seed the `PackerAppRoles` table with the three role rows. Migrate existing comma-separated role data into the join table during the database migration.

### 3.3 Authorization Middleware

The `requireAuth` middleware validates the JWT access token from the `Authorization: Bearer <token>` header. The `requireRole(...roles)` middleware checks that the authenticated user has at least one of the required roles.

**Middleware Chain Pattern**:
```
requireAuth -> requireRole('supervisor', 'system_admin') -> route handler
```

**REST Endpoint Authorization Matrix**:

| Endpoint | Required Role |
|----------|---------------|
| `POST /auth/login` | None (public) |
| `POST /auth/refresh` | None (uses refresh token) |
| `POST /auth/logout` | Any authenticated user |
| `GET /api/users` | supervisor, system_admin |
| `POST /api/users` | supervisor, system_admin |
| `PUT /api/users/:id` | system_admin (or self for password change) |
| `DELETE /api/users/:id` | system_admin |
| `GET /api/reports/*` | supervisor, system_admin |
| `GET /api/logs/*` | supervisor, system_admin |
| `POST /api/logs/activity` | Any authenticated user |
| `POST /api/logs/api` | Any authenticated user |
| `GET /health/*` | None (public -- infrastructure probes) |
| `POST /report-issue` | Any authenticated user |
| `GET /api/azure-token` | Any authenticated user |
| `ALL /api/services/*` | Any authenticated user |

### 3.4 Middleware API Contract

```javascript
// Authentication middleware - verifies JWT and attaches user to request
// Sets req.user = { id, username, roles: ['packer'], workstationId }
function requireAuth(req, res, next) { ... }

// Role-based authorization middleware
// Usage: requireRole('supervisor', 'system_admin')
// Depends on requireAuth having been called first
function requireRole(...allowedRoles) {
  return (req, res, next) => { ... }
}
```

The `requireAuth` middleware:
1. Extracts the `Authorization: Bearer <token>` header.
2. Verifies the JWT signature and expiry using `jsonwebtoken.verify()`.
3. Checks that the token issuer (`iss`) and audience (`aud`) match expected values.
4. Attaches the decoded user claims to `req.user`.
5. Returns 401 if the token is missing, expired, or invalid.

The `requireRole` middleware:
1. Checks `req.user.roles` (set by `requireAuth`) against the allowed roles.
2. Returns 403 Forbidden if the user does not have any of the required roles.

---

## 4. WebSocket Security

### 4.1 WebSocket Authentication (JWT Handshake)

**POC State**: Socket.IO `connection` event has no authentication. Any client can connect and immediately emit events like `register-station`, `supervisor-message`, `maintenance`, etc. The only check is whether a username exists in the database, done inside `register-station`.

**Production Design**:

Socket.IO middleware authenticates the connection during the handshake phase:

1. The client includes the JWT access token in the Socket.IO `auth` option during connection:
   ```javascript
   const socket = io(SERVER_URL, {
     auth: { token: accessToken }
   });
   ```

2. A Socket.IO middleware runs before the `connection` event:
   ```javascript
   io.use((socket, next) => {
     const token = socket.handshake.auth?.token;
     // Verify JWT, attach user to socket
     // Reject connection with next(new Error('Authentication error')) if invalid
   });
   ```

3. On successful authentication, `socket.user` is set with the decoded JWT claims (`id`, `username`, `roles`, `workstationId`).

4. On failure, the connection is rejected with an `Authentication error` before any event handlers are registered.

### 4.2 WebSocket Per-Event Authorization

Each event handler checks the connected user's role before processing:

| Event | Required Role | Additional Check |
|-------|--------------|------------------|
| `register-station` | packer, supervisor | Station ID must match socket's workstation claim |
| `station-status` | packer | Can only update own station |
| `request-help` | packer | Can only request from own station |
| `clear-help` | supervisor, system_admin | Can clear any packer's help request |
| `maintenance` | packer | Can only toggle own station |
| `out-of-work` | packer | Can only toggle own station |
| `supervisor-message` | supervisor, system_admin | Validated sender identity from socket.user |
| `acknowledge-message` | packer | Can only acknowledge own messages |
| `get-all-stations` | supervisor, system_admin | Packers receive only their own station data |
| `get-all-sessions` | supervisor, system_admin | Filtered by role |

**Implementation Pattern** -- a `socketRequireRole` helper:
```javascript
function socketRequireRole(socket, ...allowedRoles) {
  if (!socket.user) return false;
  return socket.user.roles.some(r => allowedRoles.includes(r));
}
```

Each event handler invokes this check and emits an `error` event to the client if unauthorized.

### 4.3 HTTP/WebSocket Session Correlation (Unified Session Binding)

**POC State**: HTTP login (`POST /auth/login`) and WebSocket station registration (`register-station`) are completely independent. A user can log in via HTTP as one user and register a WebSocket station as a different user.

**Production Design**:

- Both HTTP and WebSocket use the same JWT token.
- The WebSocket handshake validates the same JWT used for HTTP authentication.
- `socket.user.id` is the canonical user identity for all WebSocket operations.
- When a packer registers a station, the server validates that `socket.user.username` matches the registration `currentUser` field (or ignores the client-supplied username entirely in favor of the JWT-authenticated identity).
- The database `work_sessions` record references `socket.user.id` from the JWT, not a client-supplied value.

---

## 5. CORS Policy Design

**POC State**: `Access-Control-Allow-Origin: *` on all responses, including the Socket.IO CORS configuration.

**Production Design**:

Replace the custom CORS middleware with the `cors` npm package configured per environment:

```javascript
const corsOptions = {
  origin: getAllowedOrigins(process.env.NODE_ENV),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  maxAge: 86400  // 24 hours preflight cache
};
```

**Environment-Specific Origins**:

| Environment | Allowed Origins |
|-------------|----------------|
| `development` | `http://localhost:3000`, `http://localhost:5173` |
| `staging` | `https://staging-packer.company.com` |
| `production` | `https://packer.company.com`, `https://supervisor.company.com` |

**Socket.IO CORS**: The same origin list is used for the Socket.IO server configuration:
```javascript
const io = new Server(httpServer, {
  cors: { origin: getAllowedOrigins(process.env.NODE_ENV), methods: ['GET', 'POST'], credentials: true }
});
```

The `getAllowedOrigins()` function reads from the `CORS_ALLOWED_ORIGINS` environment variable (comma-separated list) with fallback to hardcoded development origins.

---

## 6. Secrets Management Architecture

**POC State**: Firebase service account key stored as `firebase-admin-key.json` on the filesystem. Azure AD credentials stored as plain environment variables. JWT signing secret does not exist (no JWTs in POC). Default users have plaintext `password123`.

**Production Design**:

### 6.1 Kubernetes Secrets (Immediate)

All sensitive values are injected via Kubernetes Secrets, mounted as environment variables:

| Secret Key | Description |
|------------|-------------|
| `JWT_SECRET` | JWT signing key (minimum 256-bit, HS256) or `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` for RS256 |
| `DB_PASSWORD` | Database connection password |
| `AZURE_CLIENT_SECRET` | Azure AD service principal secret |
| `AZURE_SUBSCRIPTION_KEY` | Azure API Management subscription key |
| `FCM_SERVICE_ACCOUNT_JSON` | Firebase service account key (base64-encoded, decoded at runtime) |
| `BCRYPT_ROUNDS` | bcrypt cost factor (default: 12) |

### 6.2 Azure Key Vault Integration (Phase 2)

For production, migrate from static K8s Secrets to Azure Key Vault with the **Azure Key Vault Provider for Secrets Store CSI Driver**:

1. Secrets are stored in Azure Key Vault.
2. The CSI driver mounts them as a volume or syncs them to K8s Secrets.
3. Pod identity (Workload Identity) is used to authenticate to Key Vault -- no static credentials needed.
4. Key Vault provides audit logging for all secret access.
5. Secrets can be rotated in Key Vault without pod restarts (using polling sync).

### 6.3 Firebase Service Account Key

Instead of a JSON file on disk:
1. Store the service account JSON as a Kubernetes Secret (base64-encoded).
2. At startup, read from the `FCM_SERVICE_ACCOUNT_JSON` environment variable.
3. Parse the JSON in memory -- never write to disk.
4. This eliminates the `firebase-admin-key.json` file from the container image.

---

## 7. Input Validation Strategy

**POC State**: Minimal validation -- only `username` is checked for presence on login. No schema validation on user creation, no sanitization on log entries, no validation on WebSocket event payloads.

**Production Design**:

Use **zod** (TypeScript-compatible, runtime schema validation) for all input validation.

### 7.1 REST Request Validation Middleware

A generic `validate(schema)` middleware that validates `req.body`, `req.query`, and `req.params`:

```javascript
function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params
    });
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation error',
        details: result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message }))
      });
    }
    // Replace req.body/query/params with sanitized values
    req.body = result.data.body;
    req.query = result.data.query;
    req.params = result.data.params;
    next();
  };
}
```

### 7.2 Validation Schemas

| Endpoint | Validated Fields |
|----------|-----------------|
| `POST /auth/login` | `username`: string, 1-255 chars, alphanumeric+underscore; `password`: string, 8-128 chars |
| `POST /api/users` | `username`: string, 1-255 chars; `password`: string, meets policy; `roles`: array of enum values; `first_name`: optional string, max 255; `last_name`: optional string, max 255 |
| `PUT /api/users/:id` | Same as create, plus `params.id`: positive integer |
| `DELETE /api/users/:id` | `params.id`: positive integer |
| `POST /api/logs/activity` | `username`: required string; `action`: required string; `station_id`, `log_type`, `data`: optional strings with max length |
| `GET /api/reports/*` | `date`, `startDate`, `endDate`: ISO date format; `packerName`: alphanumeric+underscore |

### 7.3 WebSocket Event Validation

Each WebSocket event payload is validated with a zod schema before processing. Invalid payloads result in an `error` event emitted back to the client:

| Event | Validated Fields |
|-------|-----------------|
| `register-station` | `stationId`: string, `currentUser`: string, `userRole`: enum, `computerName`: optional string |
| `station-status` | `stationId`: string, `itemsPacked`: non-negative integer, `boxesPacked`: non-negative integer, `status`: enum |
| `request-help` | `message`: string, max 500 chars |
| `supervisor-message` | `username`: string, `message`: string max 500 chars, `from`: string |
| `maintenance` | `stationId`: string, `maintenance`: boolean |
| `out-of-work` | `stationId`: string, `outOfWork`: boolean |

---

## 8. Error Sanitization

**POC State**: Error handlers return `error.message` directly to clients in all routes, e.g., `res.status(500).json({ error: error.message })`. This leaks internal system details (database errors, file paths, stack traces).

**Production Design**:

### 8.1 Global Error Handler

Replace the current error handler with a production-safe version:

```javascript
function errorHandler(err, req, res, next) {
  // Log full error internally
  logger.error('Request error', {
    method: req.method,
    path: req.path,
    error: err.message,
    stack: err.stack,
    userId: req.user?.id
  });

  // Determine safe response
  const statusCode = err.statusCode || 500;
  const isOperational = err.isOperational || false;

  res.status(statusCode).json({
    error: isOperational ? err.message : 'An internal error occurred',
    code: err.code || 'INTERNAL_ERROR',
    timestamp: new Date().toISOString(),
    requestId: req.requestId  // For support correlation
  });
}
```

### 8.2 Operational vs Programming Errors

- **Operational errors** (validation failures, not found, conflicts): Safe to return to client with descriptive message. Marked with `isOperational: true`.
- **Programming errors** (unhandled exceptions, database failures): Return generic message. Full details logged server-side only.

### 8.3 Request ID

Each request is assigned a unique `requestId` (UUID v4) via middleware. This ID is:
- Included in all log entries for the request.
- Returned in error responses so users can reference it for support.
- Propagated to WebSocket events as well.

---

## 9. Security Headers (Helmet.js)

**POC State**: No security headers are set. The custom CORS middleware is the only header-related code.

**Production Design**:

Add `helmet` middleware early in the Express middleware chain:

```javascript
const helmet = require('helmet');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],  // React may need inline styles
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "wss://*.company.com"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameSrc: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false,  // May need adjustment for WebSocket
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
```

Key headers enforced:
- `Strict-Transport-Security` (HSTS)
- `Content-Security-Policy`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 0` (CSP takes over)
- `Referrer-Policy: strict-origin-when-cross-origin`

---

## 10. Rate Limiting (Enhanced)

**POC State**: Rate limiting exists on `POST /auth/login` (5/15min) and `POST /api/users` (10/1hr), and a general API limiter (100/15min) is defined but not applied.

**Production Design**:

### 10.1 Enhanced Rate Limiting

| Endpoint | Limit | Window | Key |
|----------|-------|--------|-----|
| `POST /auth/login` | 5 | 15 min | IP + username |
| `POST /auth/refresh` | 10 | 15 min | IP |
| `POST /auth/change-password` | 3 | 15 min | IP + user ID |
| `POST /api/users` | 10 | 1 hour | IP |
| `GET /api/reports/*` | 30 | 15 min | IP + user ID |
| `ALL /api/services/*` | 60 | 15 min | IP + user ID |
| Global API | 200 | 15 min | IP |

### 10.2 Rate Limiting Backend

For single-instance deployment, the in-memory store (default `express-rate-limit`) is sufficient. For multi-replica deployment, use `rate-limit-redis` with a shared Redis instance to ensure consistent rate limiting across pods.

### 10.3 WebSocket Rate Limiting

Implement custom per-socket rate limiting for high-frequency events:
- `station-status`: Max 60 events per minute per socket (sufficient for 5-second intervals).
- `request-help`: Max 5 events per 15 minutes per socket.
- `supervisor-message`: Max 30 events per minute per socket.

---

## 11. Audit Logging

**POC State**: The application logs to `console.log`/`console.error`. Activity logs exist in the database for packer actions but no security-specific audit trail exists.

**Production Design**:

### 11.1 Security Audit Events

A new `PackerAppAuditLogs` table records all security-relevant events:

```sql
CREATE TABLE PackerAppAuditLogs (
    id SERIAL PRIMARY KEY,
    event_type VARCHAR(50) NOT NULL,    -- 'login', 'login_failed', 'logout', 'token_refresh',
                                         -- 'user_created', 'user_updated', 'user_deleted',
                                         -- 'role_changed', 'password_changed', 'account_locked'
    user_id INTEGER,
    target_user_id INTEGER,             -- For admin actions on other users
    ip_address VARCHAR(45),
    user_agent TEXT,
    details JSONB,                       -- Event-specific details
    timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES PackerAppUsers(id) ON DELETE SET NULL
);

CREATE INDEX idx_audit_timestamp ON PackerAppAuditLogs(timestamp);
CREATE INDEX idx_audit_event_type ON PackerAppAuditLogs(event_type);
CREATE INDEX idx_audit_user_id ON PackerAppAuditLogs(user_id);
```

### 11.2 Audited Events

| Event | Logged Data |
|-------|------------|
| Login success | user_id, IP, user_agent |
| Login failure | attempted username, IP, reason |
| Logout | user_id, IP |
| Token refresh | user_id, IP |
| User created | creator user_id, new user details (no password) |
| User updated | updater user_id, changed fields |
| User deleted | deleter user_id, deleted user_id |
| Role change | admin user_id, target user_id, old roles, new roles |
| Password change | user_id, IP |
| Account locked | user_id, reason, lock duration |
| WebSocket auth failure | IP, reason |

### 11.3 Structured Logging

Replace `console.log`/`console.error` with a structured logging library (e.g., `pino` or `winston`) that outputs JSON logs. This enables:
- Log aggregation in Azure Monitor / Log Analytics.
- Searchable structured fields (user_id, request_id, event_type).
- Log level filtering (error, warn, info, debug).

---

## 12. CSRF Protection

Since the production design uses httpOnly cookies for refresh tokens and Bearer tokens in headers for access tokens, CSRF protection is needed for the refresh endpoint.

**Design**:
- The `POST /auth/refresh` endpoint validates the `Origin` header against the allowed origins list.
- The refresh token cookie is set with `SameSite=Strict` which blocks cross-site requests in modern browsers.
- As a defense-in-depth measure, the refresh endpoint also accepts a CSRF token in the `X-CSRF-Token` header. The CSRF token is generated on login and provided to the client in the login response body.

---

## 13. Cross-Domain Dependencies

### 13.1 Backend Domain

- **Auth middleware**: All Express routes must be wrapped with `requireAuth` and `requireRole` middleware.
- **Socket.IO middleware**: The connection handshake must validate JWTs. Event handlers must check roles.
- **Password hashing**: The `UserService.createUser()` and `UserService.authenticate()` methods must use bcrypt.
- **JWT service**: A new `JwtService` class handles token generation, verification, and refresh.
- **Audit service**: A new `AuditService` logs security events to the database.

### 13.2 Data Domain

Schema changes required:
1. **`PackerAppUsers`**: Add `password_hash VARCHAR(255) NOT NULL` column. Remove or repurpose the existing nullable `password` column. Add `account_locked_until TIMESTAMP` column.
2. **`PackerAppRoles`**: New table for role definitions.
3. **`PackerAppUserRoles`**: New join table replacing the comma-separated `roles` column.
4. **`PackerAppRefreshTokens`**: New table storing issued refresh tokens with `jti`, `user_id`, `expires_at`, `revoked_at`.
5. **`PackerAppAuditLogs`**: New table for security audit trail.
6. **Migration**: Data migration script to convert existing `roles` column data to the join table, and to hash any existing plaintext passwords (or force password reset for all existing users).

### 13.3 Frontend Domain

- **Auth Context**: A React `AuthProvider` context that manages access token state, refresh flow, and user identity.
- **JWT Storage**: Access token in memory, refresh token in httpOnly cookie (set by server).
- **API Client**: All HTTP requests include `Authorization: Bearer <accessToken>` header. 401 responses trigger automatic token refresh.
- **WebSocket Auth**: Pass the access token in `socket.auth.token` during connection. Reconnect with a fresh token on auth failure.
- **Login Screen**: Updated to require username + password fields.
- **Protected Routes**: Components check `AuthContext` for authentication state before rendering.

### 13.4 Infrastructure Domain

- **Kubernetes Secrets**: JWT signing key, database password, Azure secrets, Firebase key must be defined as K8s Secrets.
- **CI/CD Security Scanning**: Add `npm audit` and container image scanning (e.g., Trivy) to the GitHub Actions pipeline.
- **Network Policies**: K8s NetworkPolicy to restrict pod-to-pod communication.
- **TLS Termination**: Ensure the K8s Ingress/LoadBalancer terminates TLS (HTTPS/WSS).

---

## 14. Migration Notes from POC (Prioritized by Severity)

### Phase 1 -- CRITICAL (Must Be Done Before Production)

1. **Implement JWT authentication middleware** (`requireAuth`) and apply to all protected routes.
2. **Implement RBAC middleware** (`requireRole`) with per-endpoint role checks.
3. **Add WebSocket handshake authentication** via Socket.IO middleware with JWT validation.
4. **Add per-event authorization** to all WebSocket event handlers.

### Phase 2 -- HIGH (Must Be Done Before Production)

5. **Add password-based authentication**: Add `password_hash` column, implement bcrypt hashing in `UserService`, update login endpoint to verify passwords.
6. **Configure restrictive CORS**: Replace `origin: '*'` with environment-specific allowed origins.
7. **Migrate secrets to K8s Secrets / Azure Key Vault**: Remove `firebase-admin-key.json` from codebase, inject all credentials via environment.

### Phase 3 -- MEDIUM (Should Be Done Before Production)

8. **Implement HTTP/WebSocket session correlation**: Use the same JWT for both transports, bind socket identity to JWT claims.
9. **Add input validation schemas** (zod) for all REST endpoints and WebSocket events.
10. **Add Helmet.js** security headers.
11. **Sanitize error responses** -- stop leaking `error.message` to clients.

### Phase 4 -- Enhancement (Post-Launch Hardening)

12. **Add audit logging** for all security events.
13. **Normalize roles** to a proper join table.
14. **Implement CSRF protection** for cookie-based refresh endpoint.
15. **Add structured logging** with pino/winston.
16. **Add security scanning** to CI/CD (npm audit, Trivy).
17. **Implement Redis-backed rate limiting** for multi-replica deployment.
