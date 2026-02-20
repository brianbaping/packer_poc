# Data Architecture Design -- IS Packer Production

## 1. Data Model Overview

The IS Packer production data model consists of nine core entities organized into three logical domains: **identity**, **operations**, and **observability**. The design normalizes several POC shortcuts (comma-separated roles, denormalized packer_name in sessions), introduces a proper archival tier, adds Redis caching for hot-path data, and provides a clean repository abstraction that the backend and security domains will consume.

### Entity Relationship Summary

```
users 1---* user_roles          (normalized RBAC)
users 1---* work_sessions       (packer sessions)
users 1---* user_settings       (key-value prefs)
work_sessions 1---* activity_snapshots  (periodic metrics)
work_sessions 1---* status_logs         (state transitions)
work_sessions 1---* activity_logs       (user actions)
stations (Redis)                 (ephemeral real-time state)
api_logs (standalone)            (integration audit trail)
```

---

## 2. Normalized Schema Definitions

### 2.1 `users`

The canonical user identity record. Passwords are stored as bcrypt hashes (managed by the security domain). The POC `roles TEXT` column is replaced by a proper join table.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK, auto-increment | |
| username | VARCHAR(255) | UNIQUE, NOT NULL | Login identifier |
| password_hash | VARCHAR(255) | NULL | bcrypt hash; NULL for workstation-only auth |
| first_name | VARCHAR(255) | NULL | |
| last_name | VARCHAR(255) | NULL | |
| is_active | BOOLEAN | NOT NULL, DEFAULT TRUE | Soft-delete flag |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |
| updated_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Auto-updated via trigger |

**Indexes:**
- `UNIQUE idx_users_username ON users(username)`
- `idx_users_is_active ON users(is_active) WHERE is_active = TRUE` (partial)

**Migration from POC:** Rename `PackerAppUsers` to `users`. Migrate plaintext passwords to bcrypt hashes. Drop the `roles` TEXT column after migrating data to `user_roles`. Add `is_active` column defaulting to TRUE. Convert `created_at`/`updated_at` to TIMESTAMPTZ.

---

### 2.2 `roles`

Lookup table for role definitions. Replaces the POC comma-separated string.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| name | VARCHAR(50) | UNIQUE, NOT NULL | e.g. `packer`, `supervisor`, `system_admin` |
| description | VARCHAR(255) | NULL | Human-readable description |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |

**Seed data:** `packer`, `supervisor`, `system_admin`

---

### 2.3 `user_roles`

Many-to-many join table between users and roles.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| user_id | INT | FK -> users(id) ON DELETE CASCADE, NOT NULL | |
| role_id | INT | FK -> roles(id) ON DELETE CASCADE, NOT NULL | |
| assigned_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |

**Constraints:**
- `PRIMARY KEY (user_id, role_id)` (composite)

**Indexes:**
- `idx_user_roles_role_id ON user_roles(role_id)` (for role-based lookups)

**Migration from POC:** Parse `roles` CSV string from `PackerAppUsers`, look up each role in the `roles` table, insert into `user_roles`. The POC `getByRole` query changes from `WHERE roles LIKE '%packer%'` to a proper JOIN through `user_roles`.

---

### 2.4 `work_sessions`

Tracks packer work sessions from login to logout, with computed time breakdowns.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| user_id | INT | FK -> users(id) ON DELETE RESTRICT, NOT NULL | Prevent user deletion with active sessions |
| station_id | VARCHAR(100) | NOT NULL | Workstation identifier |
| login_time | TIMESTAMPTZ | NOT NULL | Session start |
| logout_time | TIMESTAMPTZ | NULL | NULL while session is active |
| items_packed | INT | NOT NULL, DEFAULT 0 | |
| boxes_packed | INT | NOT NULL, DEFAULT 0 | |
| picklists_loaded | INT | NOT NULL, DEFAULT 0 | New: track picklist count |
| duration_minutes | NUMERIC(10,2) | NULL | Total session time |
| active_minutes | NUMERIC(10,2) | NOT NULL, DEFAULT 0 | |
| maintenance_minutes | NUMERIC(10,2) | NOT NULL, DEFAULT 0 | |
| out_of_work_minutes | NUMERIC(10,2) | NOT NULL, DEFAULT 0 | |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |

**Indexes:**
- `idx_sessions_user_id ON work_sessions(user_id)`
- `idx_sessions_login_time ON work_sessions(login_time DESC)`
- `idx_sessions_station_id ON work_sessions(station_id)`
- `idx_sessions_active ON work_sessions(logout_time) WHERE logout_time IS NULL` (partial, for unclosed session queries)

**Migration from POC:** Rename `PackerAppWorkSessions`. Drop `packer_name` column (redundant with `user_id` JOIN to `users`). Drop `role` column (redundant with `user_roles`). Change `REAL` to `NUMERIC(10,2)` for precision. Add `picklists_loaded`. Convert times to TIMESTAMPTZ.

---

### 2.5 `activity_snapshots`

Periodic snapshots of station metrics taken at configurable intervals (default 5 minutes). Subject to archival after the retention window.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| session_id | INT | FK -> work_sessions(id) ON DELETE CASCADE, NOT NULL | |
| captured_at | TIMESTAMPTZ | NOT NULL | Snapshot timestamp |
| items_packed | INT | NOT NULL | Cumulative at capture time |
| boxes_packed | INT | NOT NULL | Cumulative at capture time |
| items_per_minute | NUMERIC(8,2) | NOT NULL | Computed rate |
| status | VARCHAR(50) | NOT NULL | Station status at capture |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |

**Indexes:**
- `idx_snapshots_session_id ON activity_snapshots(session_id)`
- `idx_snapshots_captured_at ON activity_snapshots(captured_at DESC)`

**Migration from POC:** Rename from `PackerAppActivitySnapshots`. Drop `user_id` (derivable via session JOIN). Rename `timestamp` to `captured_at` (avoid SQL reserved word). Rename `items_per_min` to `items_per_minute`.

---

### 2.6 `status_logs`

Records every station status transition for time-tracking calculations.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| session_id | INT | FK -> work_sessions(id) ON DELETE CASCADE, NOT NULL | |
| station_id | VARCHAR(100) | NOT NULL | |
| status | VARCHAR(50) | NOT NULL | `active`, `maintenance`, `needs-work`, `help` |
| occurred_at | TIMESTAMPTZ | NOT NULL | When the transition happened |

**Indexes:**
- `idx_status_logs_session_id ON status_logs(session_id)`
- `idx_status_logs_occurred_at ON status_logs(occurred_at DESC)`

**Migration from POC:** Rename from `PackerAppStatusLogs`. Rename `timestamp` to `occurred_at`.

---

### 2.7 `activity_logs`

User-facing activity records (item scans, button clicks, field changes, etc.).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| user_id | INT | FK -> users(id) ON DELETE SET NULL, NULL | Nullable for system events |
| session_id | INT | FK -> work_sessions(id) ON DELETE SET NULL, NULL | Nullable for non-session events |
| station_id | VARCHAR(100) | NULL | |
| log_type | VARCHAR(100) | NOT NULL | `item_pack`, `button_click`, `api_performance`, `input_change`, `system` |
| action | VARCHAR(255) | NOT NULL | Human-readable action description |
| details | TEXT | NULL | Structured detail text |
| data | JSONB | NULL | Structured payload (JSONB in PG, NVARCHAR(MAX) in Azure SQL) |
| occurred_at | TIMESTAMPTZ | NOT NULL | |

**Indexes:**
- `idx_activity_logs_user_id ON activity_logs(user_id)`
- `idx_activity_logs_session_id ON activity_logs(session_id)`
- `idx_activity_logs_occurred_at ON activity_logs(occurred_at DESC)`
- `idx_activity_logs_log_type ON activity_logs(log_type)`

**Migration from POC:** Rename from `PackerAppActivityLogs`. Drop `username` column (derivable via user_id JOIN). Rename `timestamp` to `occurred_at`. Make `log_type` NOT NULL. Convert `data` from TEXT to JSONB (PostgreSQL) for query capability.

---

### 2.8 `api_logs`

Records all external API calls for audit and performance monitoring. Standalone table (no FK to sessions since API calls can happen outside session context).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| station_id | VARCHAR(100) | NULL | May be null for server-initiated calls |
| user_name | VARCHAR(255) | NULL | Denormalized for audit trail persistence |
| endpoint | VARCHAR(2048) | NOT NULL | Full API endpoint URL |
| method | VARCHAR(10) | NOT NULL | HTTP method |
| status_code | INT | NULL | Response status code |
| duration_ms | INT | NULL | Round-trip time |
| request_payload | TEXT | NULL | Truncated request body |
| response_summary | TEXT | NULL | Truncated response |
| error_message | TEXT | NULL | Error details if failed |
| occurred_at | TIMESTAMPTZ | NOT NULL | |

**Indexes:**
- `idx_api_logs_occurred_at ON api_logs(occurred_at DESC)`
- `idx_api_logs_station_id ON api_logs(station_id)`
- `idx_api_logs_endpoint ON api_logs(endpoint)`
- `idx_api_logs_errors ON api_logs(occurred_at DESC) WHERE error_message IS NOT NULL` (partial)

**Migration from POC:** Rename from `PackerAppApiLogs`. Rename `response_data` to `response_summary`. Rename `timestamp` to `occurred_at`. Make `station_id` nullable.

---

### 2.9 `user_settings`

Key-value store for per-user application preferences.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| user_id | INT | FK -> users(id) ON DELETE CASCADE, NOT NULL | |
| setting_key | VARCHAR(255) | NOT NULL | Setting identifier |
| setting_value | TEXT | NULL | Serialized value |
| created_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |
| updated_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |

**Constraints:**
- `UNIQUE (user_id, setting_key)`

**Indexes:**
- `idx_user_settings_user_id ON user_settings(user_id)`

**Migration from POC:** Rename from `PackerAppUserSettings`. Convert timestamps to TIMESTAMPTZ.

---

### 2.10 `schema_migrations`

Tracks applied migration versions for rollback capability.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| id | SERIAL / INT IDENTITY | PK | |
| version | VARCHAR(20) | UNIQUE, NOT NULL | Semver or sequential ID |
| name | VARCHAR(255) | NOT NULL | Migration description |
| applied_at | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | |
| checksum | VARCHAR(64) | NOT NULL | SHA-256 of migration file |
| rolled_back_at | TIMESTAMPTZ | NULL | Set if migration was reverted |

---

## 3. Database Abstraction Layer Design

### 3.1 Architecture

The POC `db-wrapper.js` is a single 393-line class with driver-specific code mixed together and a singleton export. The production design separates concerns into distinct layers:

```
DatabaseManager (public API)
  |
  +-- ConnectionProvider (interface)
  |     +-- PostgresConnectionProvider
  |     +-- SqliteConnectionProvider (dev only)
  |     +-- AzureSqlConnectionProvider
  |
  +-- QueryBuilder (parameter conversion)
  |     +-- PostgresQueryBuilder   (? -> $1)
  |     +-- SqliteQueryBuilder     (pass-through)
  |     +-- AzureSqlQueryBuilder   (? -> @p1)
  |
  +-- MigrationRunner
  +-- HealthChecker
```

### 3.2 `DatabaseManager`

The central facade class replacing `db-wrapper.js`.

**Responsibilities:**
- Initialize the correct provider based on `DB_TYPE` environment variable
- Expose `exec()`, `query()`, and `prepare()` methods with a unified API
- Delegate parameter conversion to the appropriate QueryBuilder
- Manage connection pool lifecycle (startup, health check, graceful shutdown)
- Expose connection metrics for monitoring

**Key differences from POC:**
1. No config file fallback. All configuration via environment variables (12-factor).
2. No singleton pattern. Instantiated and injected via the DI container.
3. `prepare()` returns typed statement objects with `get()`, `all()`, `run()` methods that are always async (the POC SQLite path was synchronous, which caused inconsistencies).
4. Built-in retry logic with exponential backoff (replacing the POC linear 3-second retry).
5. Structured logging instead of console.log with emoji characters.

### 3.3 Connection Providers

Each provider implements a common interface:

```typescript
interface ConnectionProvider {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getConnection(): Promise<PoolClient | Connection>;
  releaseConnection(conn): void;
  isHealthy(): Promise<boolean>;
  getMetrics(): ConnectionMetrics;
}
```

**PostgresConnectionProvider:**
- Uses `pg.Pool` with configurable pool size (default: min=2, max=20)
- `idleTimeoutMillis`: 30000
- `connectionTimeoutMillis`: 5000
- `statement_timeout`: 30000 (prevent runaway queries)
- Retry with exponential backoff: 1s, 2s, 4s, 8s, 16s (max 5 retries)

**AzureSqlConnectionProvider:**
- Uses `mssql.ConnectionPool`
- `encrypt: true`, `trustServerCertificate: false` (Azure requirement)
- Pool: min=0, max=20, `idleTimeoutMillis`: 30000
- `connectTimeout`: 30000, `requestTimeout`: 30000
- Same exponential retry pattern

**SqliteConnectionProvider (dev only):**
- Uses `better-sqlite3` for file-based storage
- No connection pool (single connection, synchronous driver)
- Wraps all operations in async wrappers for interface compatibility
- WAL mode enabled for concurrent read support

### 3.4 QueryBuilder

Handles placeholder conversion so repositories write a single SQL dialect:

- **PostgreSQL:** `?` -> `$1`, `$2`, etc.
- **Azure SQL:** `?` -> `@p1`, `@p2`, etc. with typed `request.input()` calls
- **SQLite:** Pass-through (native `?` support)

The POC appends `RETURNING id` to INSERT statements for PostgreSQL and uses `OUTPUT INSERTED.id` for Azure SQL. The production design formalizes this with an explicit `insertReturning()` method on the QueryBuilder rather than string manipulation with error fallback.

---

## 4. Repository Pattern

### 4.1 Design Principles

Each entity gets a dedicated repository class implementing a typed interface. Repositories:
- Accept a `DatabaseManager` instance via constructor injection (no singletons)
- Are stateless; all state lives in the database or cache
- Use parameterized queries exclusively (SQL injection prevention)
- Return plain objects, not ORM models (keeping the system lightweight)
- Never contain business logic (that belongs in services)

### 4.2 Repository Interfaces

**`UserRepository`**
```
findById(id: number): Promise<User | null>
findByUsername(username: string): Promise<User | null>
create(data: CreateUserDTO): Promise<number>
update(id: number, data: UpdateUserDTO): Promise<void>
softDelete(id: number): Promise<void>
restore(id: number): Promise<void>
getAll(options?: PaginationOptions): Promise<PaginatedResult<User>>
getByRole(roleName: string): Promise<User[]>
exists(username: string): Promise<boolean>
getCount(): Promise<number>
```

Changes from POC: Added `softDelete`/`restore` (POC used hard delete). Added pagination. `getByRole` uses JOIN through `user_roles` instead of LIKE on CSV string.

**`RoleRepository`**
```
findById(id: number): Promise<Role | null>
findByName(name: string): Promise<Role | null>
getAll(): Promise<Role[]>
assignToUser(userId: number, roleId: number): Promise<void>
removeFromUser(userId: number, roleId: number): Promise<void>
getUserRoles(userId: number): Promise<Role[]>
```

New repository for normalized roles.

**`SessionRepository`**
```
create(data: CreateSessionDTO): Promise<number>
close(id: number, data: CloseSessionDTO): Promise<void>
getById(id: number): Promise<WorkSession | null>
getUnclosed(): Promise<WorkSession[]>
getByUserId(userId: number, options?: PaginationOptions): Promise<PaginatedResult<WorkSession>>
getByStationId(stationId: string, options?: PaginationOptions): Promise<PaginatedResult<WorkSession>>
getByDateRange(start: Date, end: Date): Promise<WorkSession[]>
getTodayStats(userId: number): Promise<DailyStats>
updateCounts(id: number, items: number, boxes: number, picklists: number): Promise<void>
```

Changes from POC: `getTodayStats` takes `userId` instead of `packerName`. Added `picklists` to `updateCounts`. Added pagination support.

**`SnapshotRepository`**
```
create(data: CreateSnapshotDTO): Promise<number>
getBySession(sessionId: number): Promise<ActivitySnapshot[]>
getByDateRange(start: Date, end: Date): Promise<ActivitySnapshot[]>
getRecent(limit: number): Promise<ActivitySnapshot[]>
getLatestBySession(sessionId: number): Promise<ActivitySnapshot | null>
getCountBySession(sessionId: number): Promise<number>
deleteOlderThan(before: Date): Promise<number>
archiveOlderThan(before: Date): Promise<number>
```

Changes from POC: Removed `getByUser` (use session JOIN). Added `archiveOlderThan` for tiered retention.

**`ActivityLogRepository`**
```
create(data: CreateActivityLogDTO): Promise<number>
getByUser(userId: number, options?: PaginationOptions & FilterOptions): Promise<PaginatedResult<ActivityLog>>
getBySession(sessionId: number): Promise<ActivityLog[]>
getByDateRange(start: Date, end: Date, options?: FilterOptions): Promise<ActivityLog[]>
getRecent(limit: number): Promise<ActivityLog[]>
deleteOlderThan(before: Date): Promise<number>
archiveOlderThan(before: Date): Promise<number>
```

**`StatusLogRepository`**
```
create(data: CreateStatusLogDTO): Promise<number>
getBySession(sessionId: number): Promise<StatusLog[]>
getByStation(stationId: string, limit: number): Promise<StatusLog[]>
getRecent(limit: number): Promise<StatusLog[]>
deleteOlderThan(before: Date): Promise<number>
```

**`ApiLogRepository`**
```
create(data: CreateApiLogDTO): Promise<number>
getRecent(limit: number): Promise<ApiLog[]>
getByStation(stationId: string, limit: number): Promise<ApiLog[]>
getByEndpoint(endpoint: string, limit: number): Promise<ApiLog[]>
getErrors(limit: number): Promise<ApiLog[]>
getByDateRange(start: Date, end: Date): Promise<ApiLog[]>
deleteOlderThan(before: Date): Promise<number>
```

**`UserSettingsRepository`**
```
get(userId: number, key: string): Promise<string | null>
set(userId: number, key: string, value: string): Promise<void>
getAll(userId: number): Promise<Record<string, string>>
delete(userId: number, key: string): Promise<void>
deleteAll(userId: number): Promise<void>
```

**`MigrationRepository`**
```
getApplied(): Promise<Migration[]>
markApplied(version: string, name: string, checksum: string): Promise<void>
markRolledBack(version: string): Promise<void>
getLatestVersion(): Promise<string | null>
```

---

## 5. Table Naming Convention

### Decision: Use `snake_case` only. Deprecate the schema registry toggle.

The POC `SchemaRegistry` supports runtime switching between `PackerAppXXX` (modern) and `snake_case` (legacy) naming conventions via the `TABLE_NAMING_CONVENTION` environment variable. This creates unnecessary complexity and makes SQL migrations harder to manage.

**Production approach:**
- All tables use `snake_case` naming: `users`, `work_sessions`, `activity_snapshots`, etc.
- The `SchemaRegistry` class is removed entirely.
- Table names are defined as constants in a single `table-names.js` module for DRY reference.
- Migration scripts handle the rename from `PackerAppXXX` to `snake_case` during initial deployment.

This eliminates a known issue from the inspection: "Schema registry switching between modern/legacy naming -- simplify or deprecate."

---

## 6. Migration Strategy

### 6.1 Migration Framework

Production uses a lightweight custom migration runner (no heavy ORM dependency) that:

1. Reads migration files from `server/migrations/` directory
2. Files named with sequential versioning: `001_initial_schema.sql`, `002_normalize_roles.sql`, etc.
3. Each migration file contains an `-- UP` section and a `-- DOWN` section for rollback
4. The runner tracks applied migrations in the `schema_migrations` table
5. Computes SHA-256 checksum of each migration file to detect tampering
6. Supports `migrate up`, `migrate down`, `migrate status` commands
7. Runs within a transaction (PostgreSQL) or savepoint (Azure SQL) for atomicity

### 6.2 Migration File Structure

```sql
-- Migration: 001_initial_schema
-- Description: Create base tables for IS Packer application

-- UP
CREATE TABLE users ( ... );
CREATE TABLE roles ( ... );
CREATE TABLE user_roles ( ... );
-- ... remaining tables ...

-- DOWN
DROP TABLE IF EXISTS user_settings;
DROP TABLE IF EXISTS api_logs;
-- ... in reverse dependency order ...
DROP TABLE IF EXISTS users;
```

### 6.3 Initial Migration Plan

| Version | Name | Description |
|---------|------|-------------|
| 001 | `initial_schema` | Create all production tables, indexes, and constraints |
| 002 | `seed_roles` | Insert default roles (packer, supervisor, system_admin) |
| 003 | `seed_admin_user` | Create default system admin (with hashed password) |
| 004 | `migrate_poc_data` | One-time migration from PackerApp-prefixed tables (if upgrading) |

### 6.4 CI/CD Integration

- Migration runner is invoked as a pre-deployment step in the GitHub Actions pipeline
- `migrate status` runs first to detect drift
- `migrate up` applies pending migrations
- Rollback is manual via `migrate down --to <version>` to prevent accidental data loss
- The infrastructure domain provides Kubernetes Job manifests for running migrations

---

## 7. Connection Pooling Configuration

### 7.1 PostgreSQL (Staging)

```javascript
{
  min: 2,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000
}
```

### 7.2 Azure SQL (Production)

```javascript
{
  pool: {
    min: 2,
    max: 20,
    idleTimeoutMillis: 30000,
    acquireTimeoutMillis: 30000
  },
  options: {
    encrypt: true,
    trustServerCertificate: false,
    enableArithAbort: true,
    connectTimeout: 30000,
    requestTimeout: 30000
  }
}
```

### 7.3 Pool Monitoring

The `DatabaseManager` exposes metrics via the health check endpoint:

```json
{
  "pool": {
    "total": 20,
    "idle": 15,
    "waiting": 0,
    "active": 5
  },
  "latency_ms": 2,
  "status": "healthy"
}
```

These metrics are published to the infrastructure domain for Kubernetes readiness/liveness probes. If pool utilization exceeds 80% or latency exceeds 5000ms, the readiness probe fails to prevent routing additional traffic to the pod.

---

## 8. Caching Architecture

### 8.1 Redis Caching Layer

Redis is introduced as a caching layer for hot-path data that the POC served from in-memory Maps or repeated database queries.

**Cache topology:** Single Redis instance (Azure Cache for Redis in production), with sentinel/cluster upgrade path.

### 8.2 Cached Data Categories

| Data | Cache Key Pattern | TTL | Invalidation |
|------|------------------|-----|--------------|
| Station state (all) | `stations:all` | 0 (no expiry) | Write-through on every station update |
| Station state (single) | `stations:{stationId}` | 0 | Write-through |
| User by ID | `users:id:{userId}` | 300s | Invalidate on user update/delete |
| User by username | `users:username:{username}` | 300s | Invalidate on user update/delete |
| User roles | `users:roles:{userId}` | 300s | Invalidate on role assignment change |
| User settings (all) | `settings:{userId}` | 600s | Invalidate on setting change |
| Today stats | `stats:today:{userId}` | 60s | Short TTL for near-real-time accuracy |
| Active sessions list | `sessions:active` | 30s | Invalidate on session open/close |

### 8.3 Station State Persistence (Addressing Known Issue)

The POC stores station state in an in-memory `Map` (`this.stationData = new Map()`) which is lost on server restart. The production design:

1. **Write-through to Redis:** Every station state mutation writes to both the in-memory Map (for sub-millisecond WebSocket broadcast) and Redis (for persistence).
2. **Recovery on startup:** When the server process starts, it reads `stations:all` from Redis and populates the in-memory Map.
3. **TTL for stale cleanup:** Individual station keys have a 4-hour TTL. If a station has no activity (heartbeat refresh) for 4 hours, it is automatically evicted, addressing the POC issue of "Idle stations retained indefinitely -- unbounded memory growth."
4. **Multi-pod coordination:** If the system scales to multiple pods, Redis Pub/Sub broadcasts station updates across pods (future enhancement).

### 8.4 Cache Client Interface

```typescript
interface CacheClient {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: any, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  delPattern(pattern: string): Promise<void>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, field: string, value: string): Promise<void>;
  isHealthy(): Promise<boolean>;
}
```

The cache layer is optional (graceful degradation). If Redis is unavailable, the system falls back to database queries with slightly higher latency. The backend domain consumes this interface.

---

## 9. Query Optimization

### 9.1 Index Strategy

Indexes are designed around the primary access patterns identified in the POC repositories:

**High-frequency reads (covered by indexes):**
- User lookup by username (every auth request)
- Active sessions query (unclosed sessions with `logout_time IS NULL`)
- Snapshots by session (time-tracking calculations)
- Status logs by session (time-tracking calculations)
- Activity logs by timestamp (log viewer with filtering)
- API logs by timestamp (audit queries)
- Today's stats by user + date (dashboard metrics)

**Composite indexes for common query patterns:**
- `idx_sessions_user_login ON work_sessions(user_id, login_time DESC)` -- packer history
- `idx_activity_logs_type_time ON activity_logs(log_type, occurred_at DESC)` -- filtered log viewing
- `idx_api_logs_station_time ON api_logs(station_id, occurred_at DESC)` -- station API audit

### 9.2 Query Optimization Patterns

1. **All queries use parameterized placeholders.** The QueryBuilder handles dialect-specific conversion.
2. **COALESCE for aggregate defaults.** The POC session repository already does this; standardize across all aggregates.
3. **Pagination with cursor-based approach.** Replace `OFFSET/LIMIT` with keyset pagination for large result sets: `WHERE id < ? ORDER BY id DESC LIMIT ?`.
4. **Avoid SELECT *.** Repository queries should specify columns explicitly for production to prevent schema drift issues and reduce data transfer.
5. **Date range queries use indexed columns.** All temporal filters operate on the indexed `occurred_at`/`captured_at`/`login_time` columns.

---

## 10. Data Retention and Archival

### 10.1 Retention Tiers

The POC only retains activity snapshots and status logs for 30 days, then hard-deletes them. The production design introduces a three-tier retention strategy:

| Tier | Duration | Storage | Data |
|------|----------|---------|------|
| **Hot** | 0-30 days | Primary database | All tables, full fidelity |
| **Warm** | 30-365 days | Archive tables (same database) | Snapshots, status logs, activity logs, API logs |
| **Cold** | 365+ days | Azure Blob Storage (Parquet) | Aggregated summaries and raw exports |

### 10.2 Archive Tables

Each archivable table gets a corresponding `_archive` table with identical schema plus `archived_at TIMESTAMPTZ`:

- `activity_snapshots_archive`
- `status_logs_archive`
- `activity_logs_archive`
- `api_logs_archive`

The `archiveOlderThan(before)` repository method moves rows from the hot table to the archive table in batches (1000 rows per batch to avoid long locks).

### 10.3 Archival Job

A scheduled job (Node.js `setInterval` or Kubernetes CronJob) runs daily:

1. **Move to warm tier:** Rows older than 30 days are INSERT-SELECT'd into `_archive` tables, then deleted from hot tables.
2. **Export to cold tier:** Rows in archive tables older than 365 days are exported to Azure Blob Storage as Parquet files, then deleted from archive tables.
3. **Core data retained indefinitely:** `users`, `roles`, `user_roles`, `user_settings`, and `work_sessions` are never archived (they are relatively low-volume and essential for reporting).

### 10.4 Retention Configuration

Retention durations are configurable via environment variables:

- `DATA_RETENTION_HOT_DAYS=30`
- `DATA_RETENTION_WARM_DAYS=365`
- `ARCHIVAL_BATCH_SIZE=1000`
- `ARCHIVAL_SCHEDULE_CRON=0 2 * * *` (2 AM daily)

---

## 11. Cross-Domain Coordination

### 11.1 Backend Domain

The data domain provides:
- All repository interfaces (Section 4.2) that backend services will instantiate and use
- Entity type definitions (DTOs for create, update, read operations)
- `DatabaseManager` instance for dependency injection
- `CacheClient` instance for caching operations

The backend domain is responsible for:
- Service-layer business logic that calls repository methods
- WebSocket handlers that read/write station state via the cache layer
- Orchestrating transactions that span multiple repositories

### 11.2 Security Domain

The data domain provides:
- `users` table with `password_hash` column (VARCHAR(255) for bcrypt)
- `roles` and `user_roles` tables for proper RBAC (replacing CSV string)
- `UserRepository.findByUsername()` for authentication lookups
- `RoleRepository.getUserRoles()` for authorization checks
- `is_active` flag on users for account deactivation without data loss

The security domain is responsible for:
- Password hashing (bcrypt) before calling `UserRepository.create()`
- Validating passwords against `password_hash` during authentication
- Enforcing RBAC rules using the normalized `user_roles` data
- Managing JWT tokens (not stored in database)

### 11.3 Infrastructure Domain

The data domain provides:
- Migration scripts in `server/migrations/` directory
- `MigrationRunner` class for CI/CD integration
- Health check endpoint data (pool metrics, latency)
- Kubernetes Job manifest requirements for migration execution

The infrastructure domain is responsible for:
- Running migrations as a pre-deployment step in the CI/CD pipeline
- Provisioning and connecting to Azure SQL / Azure Cache for Redis
- Monitoring connection pool metrics via health endpoints
- Managing database backup schedules (Azure-level)
- Providing environment variables for all database and cache configuration
