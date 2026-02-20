# Data Architecture Design -- is-packer-poc Production

**Specialist**: data-designer
**Domain**: design-data
**Generated**: 2026-02-20

---

## 1. Target Database Selection

**Choice**: PostgreSQL 16 (Azure Database for PostgreSQL -- Flexible Server)

**Rationale**:

- The POC already supports PostgreSQL and Azure SQL via its database abstraction layer. For production, we consolidate to PostgreSQL only and eliminate the multi-database abstraction complexity (SQLite and Azure SQL/MSSQL code paths).
- Azure Database for PostgreSQL -- Flexible Server provides managed backups, high availability, automatic patching, and seamless integration with Azure App Service / AKS.
- PostgreSQL provides superior JSON support (for structured log payloads), native timestamp with time zone handling (resolving the POC's timestamp parsing issues), robust partitioning for log tables, and excellent indexing options (B-tree, GIN, BRIN).
- Eliminates the POC's `?` to `$n` placeholder conversion layer, the MSSQL `@pn` path, and the fragile `RETURNING id` error-fallback pattern.

**What We Drop**:

- SQLite support (development-only convenience; use Docker Compose with PostgreSQL for local dev)
- Azure SQL / MSSQL support (unnecessary complexity; Azure PostgreSQL covers the deployment target)
- The `better-sqlite3` and `mssql` driver dependencies
- The dual naming convention system (modern/legacy) in the schema registry -- production uses one canonical schema

---

## 2. Schema Design

All tables use the `packer` schema (not `public`) for namespace isolation. UUIDs replace auto-increment integers for primary keys to support future multi-region or sharded deployments. All timestamps use `TIMESTAMPTZ` (timestamp with time zone) to eliminate the POC's timezone parsing bugs.

### 2.1 Entity: `packer.users`

| Column        | Type          | Constraints                   | Notes                                           |
| ------------- | ------------- | ----------------------------- | ----------------------------------------------- |
| id            | UUID          | PK, DEFAULT gen_random_uuid() | Replaces SERIAL                                 |
| username      | VARCHAR(255)  | UNIQUE, NOT NULL              | Login identifier                                |
| password_hash | VARCHAR(255)  | NULLABLE                      | bcrypt hash; nullable for workstation-only auth |
| first_name    | VARCHAR(255)  | NULLABLE                      |                                                 |
| last_name     | VARCHAR(255)  | NULLABLE                      |                                                 |
| roles         | VARCHAR(50)[] | NOT NULL                      | PostgreSQL array type; replaces CSV text        |
| is_active     | BOOLEAN       | NOT NULL, DEFAULT TRUE        | Soft-delete support                             |
| created_at    | TIMESTAMPTZ   | NOT NULL, DEFAULT NOW()       |                                                 |
| updated_at    | TIMESTAMPTZ   | NOT NULL, DEFAULT NOW()       | Auto-updated via trigger                        |

**Indexes**:

- `idx_users_username` UNIQUE on `username`
- `idx_users_roles` GIN on `roles` (for array containment queries like `'packer' = ANY(roles)`)
- `idx_users_is_active` on `is_active` WHERE `is_active = TRUE` (partial index)

**Changes from POC**:

- `password` renamed to `password_hash` for clarity; coordinate with security specialist on hashing strategy
- `roles` changed from TEXT (comma-separated) to `VARCHAR(50)[]` (native PostgreSQL array) for proper querying
- Added `is_active` for soft-delete instead of hard DELETE
- UUID primary keys for distributed safety

### 2.2 Entity: `packer.work_sessions`

| Column              | Type          | Constraints                   | Notes                               |
| ------------------- | ------------- | ----------------------------- | ----------------------------------- |
| id                  | UUID          | PK, DEFAULT gen_random_uuid() |                                     |
| user_id             | UUID          | NOT NULL, FK -> users(id)     |                                     |
| packer_name         | VARCHAR(255)  | NOT NULL                      | Denormalized for report performance |
| station_id          | VARCHAR(100)  | NOT NULL                      |                                     |
| role                | VARCHAR(50)   | NOT NULL                      |                                     |
| login_time          | TIMESTAMPTZ   | NOT NULL                      |                                     |
| logout_time         | TIMESTAMPTZ   | NULLABLE                      | NULL = session still active         |
| items_packed        | INTEGER       | NOT NULL, DEFAULT 0           | CHECK >= 0                          |
| boxes_packed        | INTEGER       | NOT NULL, DEFAULT 0           | CHECK >= 0                          |
| duration_minutes    | NUMERIC(10,2) | NULLABLE                      | Calculated on session close         |
| active_minutes      | NUMERIC(10,2) | NOT NULL, DEFAULT 0           | CHECK >= 0                          |
| maintenance_minutes | NUMERIC(10,2) | NOT NULL, DEFAULT 0           | CHECK >= 0                          |
| out_of_work_minutes | NUMERIC(10,2) | NOT NULL, DEFAULT 0           | CHECK >= 0                          |
| created_at          | TIMESTAMPTZ   | NOT NULL, DEFAULT NOW()       |                                     |

**Indexes**:

- `idx_work_sessions_user_id` on `user_id`
- `idx_work_sessions_station_id` on `station_id`
- `idx_work_sessions_login_time` on `login_time` (supports date range queries and reports)
- `idx_work_sessions_packer_name_login` on `(packer_name, login_time)` (composite for daily summary and packer history reports)
- `idx_work_sessions_unclosed` on `id` WHERE `logout_time IS NULL` (partial index for unclosed session queries)

**Foreign Keys**:

- `user_id` REFERENCES `packer.users(id)` ON DELETE RESTRICT (do not cascade-delete sessions when a user is removed; use soft-delete)

**Changes from POC**:

- Changed from `REAL` to `NUMERIC(10,2)` for minute values (precision matters for reports)
- Added CHECK constraints on non-negative integer columns
- FK changed from CASCADE to RESTRICT (safety)
- Added composite index for the two most common report queries

### 2.3 Entity: `packer.activity_snapshots`

| Column        | Type         | Constraints                       | Notes                                    |
| ------------- | ------------ | --------------------------------- | ---------------------------------------- |
| id            | UUID         | PK, DEFAULT gen_random_uuid()     |                                          |
| user_id       | UUID         | NOT NULL, FK -> users(id)         |                                          |
| session_id    | UUID         | NOT NULL, FK -> work_sessions(id) |                                          |
| captured_at   | TIMESTAMPTZ  | NOT NULL                          | Renamed from `timestamp` (reserved word) |
| items_packed  | INTEGER      | NOT NULL                          | CHECK >= 0                               |
| boxes_packed  | INTEGER      | NOT NULL                          | CHECK >= 0                               |
| items_per_min | NUMERIC(8,2) | NOT NULL                          | CHECK >= 0                               |
| status        | VARCHAR(50)  | NOT NULL                          |                                          |

**Indexes**:

- `idx_activity_snapshots_session_id` on `session_id`
- `idx_activity_snapshots_captured_at` on `captured_at` (supports retention cleanup)
- `idx_activity_snapshots_user_session` on `(user_id, session_id)` (composite for user-session lookups)

**Foreign Keys**:

- `user_id` REFERENCES `packer.users(id)` ON DELETE RESTRICT
- `session_id` REFERENCES `packer.work_sessions(id)` ON DELETE CASCADE (snapshots are meaningless without their session)

### 2.4 Entity: `packer.status_logs`

| Column     | Type         | Constraints                       | Notes                                       |
| ---------- | ------------ | --------------------------------- | ------------------------------------------- |
| id         | UUID         | PK, DEFAULT gen_random_uuid()     |                                             |
| session_id | UUID         | NOT NULL, FK -> work_sessions(id) |                                             |
| station_id | VARCHAR(100) | NOT NULL                          |                                             |
| status     | VARCHAR(50)  | NOT NULL                          | e.g., 'active', 'maintenance', 'needs-work' |
| logged_at  | TIMESTAMPTZ  | NOT NULL                          | Renamed from `timestamp`                    |

**Indexes**:

- `idx_status_logs_session_id` on `session_id`
- `idx_status_logs_logged_at` on `logged_at`
- `idx_status_logs_session_logged` on `(session_id, logged_at ASC)` (composite for time tracking calculation -- the primary access pattern)

**Foreign Keys**:

- `session_id` REFERENCES `packer.work_sessions(id)` ON DELETE CASCADE

### 2.5 Entity: `packer.api_logs` (Partitioned)

This is a high-volume table. Use declarative range partitioning on `logged_at` by month.

| Column          | Type         | Constraints               | Notes                                   |
| --------------- | ------------ | ------------------------- | --------------------------------------- |
| id              | UUID         | DEFAULT gen_random_uuid() |                                         |
| logged_at       | TIMESTAMPTZ  | NOT NULL                  | Renamed from `timestamp`; partition key |
| station_id      | VARCHAR(100) | NOT NULL                  |                                         |
| user_name       | VARCHAR(255) | NULLABLE                  |                                         |
| endpoint        | TEXT         | NOT NULL                  |                                         |
| method          | VARCHAR(10)  | NOT NULL                  |                                         |
| status_code     | SMALLINT     | NULLABLE                  |                                         |
| duration_ms     | INTEGER      | NULLABLE                  |                                         |
| request_payload | JSONB        | NULLABLE                  | Changed from TEXT to JSONB              |
| response_data   | JSONB        | NULLABLE                  | Changed from TEXT to JSONB              |
| error_message   | TEXT         | NULLABLE                  |                                         |

**Primary Key**: `(id, logged_at)` -- composite required for partitioned tables

**Partitioning**: `PARTITION BY RANGE (logged_at)` with monthly partitions auto-created by pg_partman or a scheduled migration task.

**Indexes** (per partition):

- `idx_api_logs_logged_at` on `logged_at` (BRIN index -- excellent for append-only time-series data)
- `idx_api_logs_station_id` on `station_id`
- `idx_api_logs_error` on `id` WHERE `error_message IS NOT NULL` (partial index for error queries)

**Changes from POC**:

- `request_payload` and `response_data` changed from TEXT to JSONB for structured querying
- Partitioned by month for efficient retention (DROP PARTITION vs. DELETE)
- BRIN index on timestamp for space-efficient time range scans

### 2.6 Entity: `packer.activity_logs` (Partitioned)

Another high-volume table, also partitioned by month on `logged_at`.

| Column     | Type         | Constraints               | Notes                              |
| ---------- | ------------ | ------------------------- | ---------------------------------- |
| id         | UUID         | DEFAULT gen_random_uuid() |                                    |
| user_id    | UUID         | NULLABLE, FK -> users(id) |                                    |
| username   | VARCHAR(255) | NULLABLE                  | Denormalized for query performance |
| session_id | UUID         | NULLABLE                  |                                    |
| station_id | VARCHAR(100) | NULLABLE                  |                                    |
| log_type   | VARCHAR(100) | NULLABLE                  |                                    |
| action     | VARCHAR(255) | NOT NULL                  |                                    |
| details    | TEXT         | NULLABLE                  |                                    |
| data       | JSONB        | NULLABLE                  | Changed from TEXT to JSONB         |
| logged_at  | TIMESTAMPTZ  | NOT NULL                  | Renamed; partition key             |

**Primary Key**: `(id, logged_at)` -- composite for partitioning

**Partitioning**: `PARTITION BY RANGE (logged_at)` with monthly partitions.

**Indexes** (per partition):

- `idx_activity_logs_logged_at` BRIN on `logged_at`
- `idx_activity_logs_username` on `username`
- `idx_activity_logs_session_id` on `session_id`
- `idx_activity_logs_log_type` on `log_type`

### 2.7 Entity: `packer.user_settings`

| Column        | Type         | Constraints                   | Notes                      |
| ------------- | ------------ | ----------------------------- | -------------------------- |
| id            | UUID         | PK, DEFAULT gen_random_uuid() |                            |
| user_id       | UUID         | NOT NULL, FK -> users(id)     |                            |
| setting_key   | VARCHAR(255) | NOT NULL                      |                            |
| setting_value | JSONB        | NULLABLE                      | Changed from TEXT to JSONB |
| created_at    | TIMESTAMPTZ  | NOT NULL, DEFAULT NOW()       |                            |
| updated_at    | TIMESTAMPTZ  | NOT NULL, DEFAULT NOW()       |                            |

**Unique Constraint**: `(user_id, setting_key)`

**Indexes**:

- `idx_user_settings_user_id` on `user_id`

**Foreign Keys**:

- `user_id` REFERENCES `packer.users(id)` ON DELETE CASCADE

---

## 3. Entity Relationship Summary

```
packer.users (1) --< (N) packer.work_sessions
packer.users (1) --< (N) packer.activity_logs
packer.users (1) --< (N) packer.user_settings
packer.work_sessions (1) --< (N) packer.activity_snapshots
packer.work_sessions (1) --< (N) packer.status_logs
packer.api_logs (standalone -- no FK, high-volume)
packer.activity_logs (weak FK to users -- nullable)
```

---

## 4. Repository Pattern Design

The POC has four repositories (User, Session, Activity, Snapshot) plus a QueryHelpers class that duplicates repository logic. For production, we clean this up.

### 4.1 Repository Interface Contract

All repositories implement a consistent TypeScript-style interface:

```
interface Repository<T> {
  findById(id: UUID): Promise<T | null>
  create(data: CreateDTO): Promise<T>
  update(id: UUID, data: UpdateDTO): Promise<T>
  delete(id: UUID): Promise<void>
}
```

Specialized query methods are added per repository but follow naming conventions:

- `findBy*` -- returns single entity or null
- `findAllBy*` -- returns array
- `count*` -- returns number
- `exists*` -- returns boolean

### 4.2 Repository Catalog

| Repository               | Entity                               | Implements Features | Key Methods                                                                                                                                             |
| ------------------------ | ------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UserRepository`         | users                                | feat-110            | findByUsername, findById, create, update, softDelete, getAll, getByRole, exists                                                                         |
| `SessionRepository`      | work_sessions                        | feat-120            | create, close, findById, findUnclosed, findByUserId, findByStationId, findByDateRange, getTodayStats, updateCounts                                      |
| `ActivityRepository`     | activity_logs, api_logs, status_logs | feat-130, feat-160  | createActivityLog, createApiLog, createStatusLog, findActivityLogsByUser, findApiLogsByStation, findStatusLogsBySession, findApiErrors, findByDateRange |
| `SnapshotRepository`     | activity_snapshots                   | feat-140            | create, findBySession, findByUser, findByDateRange, getLatestBySession, deleteOlderThan                                                                 |
| `UserSettingsRepository` | user_settings                        | feat-102            | get, set, getAll, delete                                                                                                                                |

### 4.3 Elimination of QueryHelpers

The POC's `QueryHelpers` class is a second, parallel data access layer that duplicates every repository. In production, it is removed entirely. All data access goes through repositories. The reports routes that currently use raw `db.prepare()` calls will use repository methods or a dedicated `ReportRepository` for complex aggregation queries.

### 4.4 Elimination of Schema Registry (Simplified)

The POC's `SchemaRegistry` with dual naming conventions (modern/legacy) is eliminated. In production:

- One canonical naming convention: `packer.<table_name>` (snake_case within the `packer` schema)
- Table names are constants in a shared config module, not a runtime-configurable registry
- No template variable resolution (`{{Users}}`) -- just use the table names directly
- The `TABLE_NAMING_CONVENTION` environment variable is removed

---

## 5. Database Abstraction Layer (feat-100) Redesign

### 5.1 What Changes

The POC's `DatabaseWrapper` singleton is a 390-line class that handles three database backends with parameter conversion, retry logic, and a `.prepare()` method that returns different objects per backend. For production:

**Replace with**: A thin wrapper around the `pg` Pool, using parameterized queries natively with `$1, $2` syntax. No placeholder conversion.

**Architecture**:

```
DatabaseService
  ├── pool: pg.Pool (managed connection pool)
  ├── initialize(): connect with retry
  ├── query(sql, params): raw query
  ├── getClient(): for transactions
  ├── healthCheck(): for readiness probes
  └── shutdown(): graceful pool drain
```

### 5.2 Connection Pooling

| Parameter               | Value            | Rationale                                               |
| ----------------------- | ---------------- | ------------------------------------------------------- |
| max                     | 20               | Matches POC default; adequate for typical AKS pod count |
| min                     | 2                | Keep warm connections for latency                       |
| idleTimeoutMillis       | 30000            | Release idle connections after 30s                      |
| connectionTimeoutMillis | 5000             | Fail fast on connection issues                          |
| statement_timeout       | 30000            | Kill queries running > 30s                              |
| application_name        | 'is-packer-prod' | Identify in pg_stat_activity                            |

### 5.3 Transaction Support

The POC has no transaction support. Production adds:

```javascript
async withTransaction(fn) {
  const client = await this.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
```

Use cases: session creation + initial status log, session close + final snapshot, user creation + default settings.

### 5.4 Retry Logic

The POC's 10-attempt retry with 3-second delay on initialization is kept but improved:

- Exponential backoff: 1s, 2s, 4s, 8s, 16s (capped at 30s)
- Maximum 10 attempts
- Circuit breaker pattern for runtime query failures

---

## 6. Migration Strategy

### 6.1 Framework Selection

**Choice**: `node-pg-migrate`

**Rationale**:

- Lightweight, SQL-first migration tool (no ORM overhead)
- Supports both SQL files and JavaScript migration functions
- Integrates with the `pg` driver we already use
- Simpler than Knex migrations for a project that does not need a query builder

### 6.2 Migration Plan

```
migrations/
  001_create_schema.sql              -- CREATE SCHEMA packer;
  002_create_users.sql               -- users table with UUID, roles array
  003_create_work_sessions.sql       -- work_sessions with FKs
  004_create_activity_snapshots.sql  -- snapshots with FKs
  005_create_status_logs.sql         -- status_logs with FKs
  006_create_api_logs.sql            -- partitioned api_logs
  007_create_activity_logs.sql       -- partitioned activity_logs
  008_create_user_settings.sql       -- user_settings
  009_create_indexes.sql             -- all indexes
  010_create_triggers.sql            -- updated_at triggers
  011_seed_default_users.sql         -- default supervisor user (env-configurable password)
```

### 6.3 Migration Execution

- Migrations run automatically on application startup (before HTTP server starts)
- `node-pg-migrate` tracks applied migrations in `pgmigrations` table
- CI/CD pipeline runs migrations as a pre-deploy step in the AKS deployment
- Rollback: each migration has a corresponding `down` function

### 6.4 Data Migration from POC

If migrating existing POC data:

1. Export from source database (SQLite or existing PostgreSQL)
2. Transform: convert TEXT roles to array, rename timestamp columns, generate UUIDs
3. Load into production schema via a one-time migration script
4. Verify row counts and referential integrity

---

## 7. Data Retention and Archival Policy

This is a new capability -- the POC has no automatic retention (identified as a known issue).

### 7.1 Retention Windows

| Entity             | Hot (Online) | Warm (Archive) | Cold (Delete)       |
| ------------------ | ------------ | -------------- | ------------------- |
| users              | Indefinite   | N/A            | Never (soft-delete) |
| work_sessions      | 90 days      | 1 year         | After 1 year        |
| activity_snapshots | 30 days      | 90 days        | After 90 days       |
| status_logs        | 90 days      | 1 year         | After 1 year        |
| api_logs           | 30 days      | 90 days        | After 90 days       |
| activity_logs      | 30 days      | 90 days        | After 90 days       |
| user_settings      | Indefinite   | N/A            | On user delete      |

### 7.2 Implementation

**Partitioned tables (api_logs, activity_logs)**:

- Monthly partitions auto-created 3 months ahead
- Retention by dropping old partitions: `DROP TABLE packer.api_logs_y2025m01` -- instantaneous, no vacuum needed
- Managed by a scheduled PostgreSQL function or pg_cron job

**Non-partitioned tables (activity_snapshots, status_logs)**:

- Scheduled DELETE queries running during low-traffic windows (e.g., 2:00 AM UTC)
- Batch deletes of 10,000 rows per iteration to avoid long locks
- Example: `DELETE FROM packer.activity_snapshots WHERE captured_at < NOW() - INTERVAL '90 days' LIMIT 10000`

**Warm archive**:

- Before deletion, rows are exported to Azure Blob Storage as compressed Parquet files
- Archive job runs daily, exports records in the warm-to-cold transition window
- Parquet files are queryable via Azure Synapse or external tools if historical analysis is needed

### 7.3 Scheduled Jobs

Use `pg_cron` extension (available on Azure PostgreSQL Flexible Server):

```sql
-- Drop api_logs partitions older than 90 days (runs monthly)
SELECT cron.schedule('retention-api-logs', '0 3 1 * *', $$
  SELECT packer.drop_old_partitions('api_logs', INTERVAL '90 days');
$$);

-- Delete old snapshots (runs nightly)
SELECT cron.schedule('retention-snapshots', '0 2 * * *', $$
  DELETE FROM packer.activity_snapshots
  WHERE captured_at < NOW() - INTERVAL '90 days'
$$);
```

---

## 8. Caching Strategy

### 8.1 Coordination with Backend (Redis)

The backend specialist will manage Redis infrastructure. The data layer provides the following cache integration points:

| Cache Key Pattern                  | Data                  | TTL           | Invalidation                |
| ---------------------------------- | --------------------- | ------------- | --------------------------- |
| `user:{id}`                        | User entity           | 5 min         | On user update/delete       |
| `user:username:{username}`         | User entity           | 5 min         | On user update/delete       |
| `session:active:{station_id}`      | Active session        | 0 (real-time) | On session close/disconnect |
| `station:state:{station_id}`       | Station state JSON    | 0 (real-time) | On any station event        |
| `stats:daily:{packer_name}:{date}` | Daily stats aggregate | 1 min         | On session close            |
| `report:daily-summary:{date}`      | Daily summary report  | 5 min         | On session close            |

### 8.2 Cache-Aside Pattern

Repositories implement cache-aside (lazy-loading):

1. Check Redis for cached value
2. If miss, query PostgreSQL
3. Store result in Redis with TTL
4. Return result

Write-through for mutations:

1. Write to PostgreSQL
2. Invalidate (delete) relevant cache keys
3. Next read populates cache

### 8.3 Station State Persistence

The POC stores all station state in-memory (a Map in the socket handler). This is lost on pod restart. For production:

- Station state is written to Redis on every state change (already real-time via WebSocket events)
- On pod restart, station state is rebuilt from Redis
- Redis key: `station:state:{station_id}` with HASH type
- This is coordinated with the backend specialist who owns the WebSocket handlers

---

## 9. Query Optimization

### 9.1 Known Heavy Queries

**Daily Summary Report** (feat-007):

```sql
SELECT packer_name, COUNT(*), SUM(items_packed), SUM(boxes_packed), ...
FROM packer.work_sessions
WHERE login_time >= $1 AND login_time <= $2
GROUP BY packer_name
ORDER BY SUM(items_packed) DESC
```

**Optimization**: Composite index `(packer_name, login_time)` covers both the WHERE filter and GROUP BY. For frequently-requested dates, cache the result in Redis for 5 minutes.

**Time Tracking Calculation** (feat-320):

```sql
SELECT * FROM packer.status_logs
WHERE session_id = $1
ORDER BY logged_at ASC
```

**Optimization**: Composite index `(session_id, logged_at ASC)` provides an index-only scan for this query.

**API Logs Retrieval with Pagination** (feat-010):

```sql
SELECT * FROM packer.api_logs
WHERE logged_at >= $1 AND logged_at <= $2 AND station_id = $3
ORDER BY logged_at DESC
LIMIT $4 OFFSET $5
```

**Optimization**: BRIN index on `logged_at` for partition pruning. B-tree on `station_id` for additional filtering. Pagination uses keyset pagination (cursor-based) instead of OFFSET for large datasets.

**Packer History Report** (feat-008):

```sql
SELECT id, station_id, login_time, logout_time, items_packed, ...
FROM packer.work_sessions
WHERE packer_name = $1 AND login_time >= $2 AND login_time <= $3
ORDER BY login_time DESC
```

**Optimization**: Same composite index `(packer_name, login_time)`.

### 9.2 Pagination Strategy

Replace OFFSET-based pagination (POC pattern) with cursor-based (keyset) pagination for all log tables:

```sql
-- Instead of: LIMIT 50 OFFSET 200
-- Use: WHERE logged_at < $cursor ORDER BY logged_at DESC LIMIT 50
```

Benefits: O(1) performance regardless of page depth; OFFSET degrades as O(N).

### 9.3 Query Plan Monitoring

- Enable `pg_stat_statements` extension to track slow queries
- Set `log_min_duration_statement = 500` (log queries > 500ms)
- Application-level query timing logged at WARN level if > 200ms
- Periodic `EXPLAIN ANALYZE` runs on critical queries during load testing

---

## 10. Database Initialization for Production (feat-890)

### 10.1 Replace Shell Scripts

The POC uses `init.sh`, `setup-postgresql.sh`, and raw SQL files for setup. For production:

- Database creation is handled by Terraform / Azure CLI (infrastructure concern)
- Schema creation and migrations handled by `node-pg-migrate` on application startup
- Seed data (default supervisor user) is a migration, not a shell script
- No interactive prompts (`read -p` in setup-postgresql.sh is removed)

### 10.2 Startup Sequence

```
1. Load environment configuration
2. Initialize DatabaseService (connect to PostgreSQL with retry)
3. Run pending migrations (node-pg-migrate)
4. Initialize repositories (pass pool reference)
5. Initialize services (pass repository references)
6. Start HTTP server and WebSocket server
```

---

## 11. Cross-Domain Coordination Notes

### With design-backend:

- Repositories expose async interfaces; all methods return Promises
- Backend receives repository instances via dependency injection (constructor pattern, same as POC)
- Reports routes should move from direct `db.prepare()` calls to repository methods
- Backend owns the Redis client instance; data layer receives it for cache operations

### With design-security:

- `password_hash` column stores bcrypt hashes; security specialist defines the hashing policy
- Sensitive columns (password_hash) are excluded from default SELECT projections in UserRepository
- User soft-delete (`is_active = false`) instead of hard delete preserves audit trail
- Database connection credentials managed via Azure Key Vault, injected as environment variables

### With design-infrastructure:

- Azure Database for PostgreSQL -- Flexible Server (General Purpose tier, 2 vCores, 8 GB RAM for production)
- Automated backups: 7-day retention with point-in-time restore
- Read replica for reporting queries if load warrants (future optimization)
- `pg_cron` extension must be enabled for retention jobs
- `pg_stat_statements` extension must be enabled for query monitoring
- Database deployed in same VNet as AKS cluster for private networking
