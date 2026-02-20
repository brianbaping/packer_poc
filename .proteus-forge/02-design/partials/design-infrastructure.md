# Infrastructure Design: is-packer-poc Production

## 1. Docker Build Architecture

### Current State

The POC uses a two-stage Docker build: Stage 1 builds the frontend React apps via Vite, and Stage 2 assembles a production image with nginx + Node.js managed by supervisord. The nginx configuration is inline via `echo` commands, making it hard to maintain or audit.

### Production Design

**Three-Stage Build with Optimization:**

1. **Stage 1 -- Dependency Installer** (`deps`): Copies only `package*.json` files and runs `npm ci`. This stage is cached independently so dependency installation only reruns when lockfiles change, not on every source code change.

2. **Stage 2 -- Frontend Builder** (`frontend-builder`): Copies source code from the workspace and runs Vite builds for both packer-app and supervisor-app. Build arguments (`VITE_API_BASE_URL`, `VITE_AZURE_SUBSCRIPTION_KEY`) are injected at this stage. Output is two dist directories.

3. **Stage 3 -- Production Image** (`production`): Based on `node:22-alpine` (LTS). Installs only nginx and supervisord (no dev dependencies). Copies built frontend assets from Stage 2 and production server dependencies. Uses a proper nginx config file (COPY instead of echo). Runs as a non-root user for security hardening.

**Key Improvements:**

- Pin the Node.js base image to a specific digest for reproducibility: `node:22-alpine@sha256:<digest>`
- Add a `.dockerignore` file excluding `node_modules/`, `.git/`, `*.md`, `packing-history.db`, test files, and IDE config
- Use `--mount=type=cache,target=/root/.npm` on `npm ci` for faster rebuilds
- Add `LABEL` metadata using OCI image spec (source, revision, created, version)
- Run the final container as a non-root user (`node` user, UID 1000)
- Add Trivy or Grype scan as a build step (see CI/CD section)
- Final image target size: under 200MB (compared to current ~350MB estimated)

**Nginx Configuration File:**
Move from inline `echo` commands to a proper `nginx/default.conf` file that is COPYed into the image. This enables version control, linting, and easier review.

---

## 2. Nginx Configuration Design

### Current State

The POC nginx config is generated inline in the Dockerfile. It proxies `/socket.io/`, `/api/`, `/auth`, and `/health` to the Node.js backend on port 3002, and serves static frontend assets. It lacks security headers, compression, caching headers, and WebSocket tuning.

### Production Design

**File: `nginx/default.conf`** (externalized from Dockerfile)

**Security Headers:**

```
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
X-XSS-Protection: 1; mode=block
Referrer-Policy: strict-origin-when-cross-origin
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' wss: ws:; img-src 'self' data:;
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

**Compression:**

- Enable gzip for text/html, text/css, application/javascript, application/json, image/svg+xml
- Minimum size: 1024 bytes
- Compression level: 6

**Static Asset Caching:**

- Hashed assets (JS, CSS from Vite build): `Cache-Control: public, max-age=31536000, immutable`
- HTML files: `Cache-Control: no-cache` (to ensure fresh deployments are picked up)
- Fonts and images: `Cache-Control: public, max-age=604800`

**WebSocket Proxy Tuning:**

```
location /socket.io/ {
    proxy_pass http://localhost:3002;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 86400s;        # 24h for long-lived WS connections
    proxy_send_timeout 86400s;
    proxy_connect_timeout 10s;
    proxy_buffering off;              # Disable buffering for real-time
}
```

**API Proxy:**

- Add `proxy_set_header X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`
- Set appropriate timeouts (30s read, 10s connect)
- Enable request body size limit: `client_max_body_size 10m;`

**Health Check Passthrough:**

- The `/health` location continues to proxy to the Node.js backend
- Add an nginx-level stub status endpoint at `/nginx-health` for container-level health checks

**Rate Limiting at Nginx Level:**

- Define `limit_req_zone` for API endpoints: 10 requests/second per IP with burst of 20
- This complements the application-level rate limiting already present

---

## 3. Kubernetes Deployment Design

### Current State

The POC uses Kustomize with a base deployment, service, configmap, namespace, and service account. Overlays for dev (2 replicas) and prod (3 replicas, higher resources) exist. The service uses `LoadBalancer` type with `ClientIP` session affinity (3-hour timeout). Health probes exist but the liveness probe targets `/` (nginx) rather than a dedicated liveness endpoint.

### Production Design

**Base Deployment Enhancements:**

- **Liveness Probe**: Change from `GET /` (which just checks nginx) to `GET /health/live` (which checks the Node.js process is responsive). This accurately detects when the application process is hung.

  ```yaml
  livenessProbe:
    httpGet:
      path: /health/live
      port: 3001
    initialDelaySeconds: 30
    periodSeconds: 15
    timeoutSeconds: 5
    failureThreshold: 3
  ```

- **Readiness Probe**: Change to `GET /health/ready` to verify database connectivity before routing traffic.

  ```yaml
  readinessProbe:
    httpGet:
      path: /health/ready
      port: 3001
    initialDelaySeconds: 10
    periodSeconds: 10
    timeoutSeconds: 5
    failureThreshold: 3
  ```

- **Startup Probe** (new): Allows slow startup without affecting liveness.

  ```yaml
  startupProbe:
    httpGet:
      path: /health/live
      port: 3001
    initialDelaySeconds: 5
    periodSeconds: 5
    failureThreshold: 30 # 150s max startup
  ```

- **Security Context:**

  ```yaml
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
    readOnlyRootFilesystem: false # nginx needs writable temp dirs
    allowPrivilegeEscalation: false
    capabilities:
      drop: ['ALL']
  ```

- **Deployment Strategy:**

  ```yaml
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  ```

  Zero-downtime deployments: never remove a pod before a new one is ready.

- **Topology Spread Constraints** (prod overlay):
  ```yaml
  topologySpreadConstraints:
    - maxSkew: 1
      topologyKey: topology.kubernetes.io/zone
      whenUnsatisfiable: ScheduleAnyway
      labelSelector:
        matchLabels:
          app: packing-app
  ```

**New Manifests to Add:**

1. **PodDisruptionBudget (PDB):**

   ```yaml
   apiVersion: policy/v1
   kind: PodDisruptionBudget
   metadata:
     name: packing-app-pdb
   spec:
     minAvailable: 1
     selector:
       matchLabels:
         app: packing-app
   ```

2. **HorizontalPodAutoscaler (HPA)** (prod overlay only):

   ```yaml
   apiVersion: autoscaling/v2
   kind: HorizontalPodAutoscaler
   metadata:
     name: packing-app-hpa
   spec:
     scaleTargetRef:
       apiVersion: apps/v1
       kind: Deployment
       name: packing-app
     minReplicas: 3
     maxReplicas: 8
     metrics:
       - type: Resource
         resource:
           name: cpu
           target:
             type: Utilization
             averageUtilization: 70
       - type: Resource
         resource:
           name: memory
           target:
             type: Utilization
             averageUtilization: 80
   ```

3. **NetworkPolicy:**
   ```yaml
   apiVersion: networking.k8s.io/v1
   kind: NetworkPolicy
   metadata:
     name: packing-app-netpol
   spec:
     podSelector:
       matchLabels:
         app: packing-app
     policyTypes: [Ingress, Egress]
     ingress:
       - from: [] # Allow from load balancer / ingress controller
         ports:
           - port: 3001
     egress:
       - to: [] # Allow egress to database, Azure services, FCM
         ports:
           - port: 443 # HTTPS (Azure, FCM)
           - port: 1433 # Azure SQL
           - port: 5432 # PostgreSQL
           - port: 6379 # Redis
           - port: 53 # DNS
             protocol: UDP
   ```

### Overlay Structure

**Staging Overlay** (new): Added between dev and prod for pre-production validation.

| Property       | Dev         | Staging         | Prod         |
| -------------- | ----------- | --------------- | ------------ |
| Replicas       | 1           | 2               | 3 (HPA: 3-8) |
| CPU request    | 100m        | 200m            | 200m         |
| CPU limit      | 500m        | 500m            | 1000m        |
| Memory request | 256Mi       | 512Mi           | 512Mi        |
| Memory limit   | 1Gi         | 1Gi             | 2Gi          |
| PDB            | No          | Yes (min 1)     | Yes (min 2)  |
| HPA            | No          | No              | Yes          |
| Network Policy | Permissive  | Restrictive     | Restrictive  |
| Image tag      | `dev-<sha>` | `staging-<sha>` | `<semver>`   |

---

## 4. CI/CD Pipeline Design

### Current State

A single GitHub Actions workflow builds and deploys to AKS dev. Secrets are created inline via `kubectl create secret`. E2E tests are disabled. No staging environment, no rollback mechanism, and no image scanning.

### Production Design

**Workflow Split:**

1. **`ci.yml`** -- Runs on every push and PR:
   - Lint (ESLint)
   - Unit and integration tests with coverage
   - Coverage threshold enforcement (fail if below 70% lines)
   - Build Docker image (without push, for validation)
   - Run Trivy container scan on built image
   - Upload SARIF results to GitHub Security tab

2. **`deploy-dev.yml`** -- Runs on push to `main`:
   - Build and push Docker image with tag `dev-<sha8>`
   - Deploy to AKS dev cluster via Kustomize dev overlay
   - Run health checks and smoke tests (existing pattern, refined)
   - Run E2E tests against dev environment (Playwright, once enabled)

3. **`deploy-staging.yml`** -- Manual trigger or on tag `rc-*`:
   - Promote the dev-tested image by retagging to `staging-<sha8>`
   - Deploy to AKS staging cluster via Kustomize staging overlay
   - Run full E2E test suite
   - Run load/soak tests (k6 or similar)
   - Require manual approval gate before prod promotion

4. **`deploy-prod.yml`** -- Manual trigger on tag `v*.*.*`:
   - Promote the staging-tested image by retagging to semantic version
   - Deploy to AKS prod cluster via Kustomize prod overlay with rolling update
   - Run health checks and smoke tests
   - Automated rollback: if health checks fail within 5 minutes, run `kubectl rollout undo`
   - Post-deploy notification to team (Slack/Teams webhook)

**Secret Management Improvements:**

- Migrate from inline `kubectl create secret` to **Azure Key Vault + CSI Secret Store Driver**
- Use `SecretProviderClass` CRD to mount secrets as volumes or sync to Kubernetes Secrets
- Remove all secret values from GitHub Actions; only keep Key Vault access credentials
- Use Azure Workload Identity (already partially configured via service account annotations) for zero-secret pod authentication

**Image Registry Migration:**

- Move from Docker Hub to **Azure Container Registry (ACR)** for:
  - Private image hosting
  - ACR integration with AKS (managed identity pull, no image pull secrets needed)
  - Built-in Trivy scanning via Microsoft Defender for Containers
  - Geo-replication for multi-region deployments
  - Image retention policies

**Rollback Strategy:**

- Kubernetes rolling update with `maxUnavailable: 0` ensures availability during deployment
- Keep last 5 ReplicaSets via `spec.revisionHistoryLimit: 5`
- Automated rollback in CI/CD if post-deploy health checks fail
- Manual rollback: `kubectl rollout undo deployment/packing-app`
- Canary option for future: use Flagger or Argo Rollouts if needed

---

## 5. Observability Strategy

### Current State

The POC logs to console via `console.log` with emoji prefixes. No structured logging, no metrics, no distributed tracing. The only monitoring is the health endpoint.

### Production Design

**Structured JSON Logging:**

- Replace `console.log/warn/error` with a structured logger (e.g., `pino`)
- Log format:
  ```json
  {
    "level": "info",
    "timestamp": "2026-02-20T12:00:00.000Z",
    "service": "packing-app",
    "traceId": "<correlation-id>",
    "message": "Station registered",
    "stationId": "WS-01",
    "userId": "packer123",
    "duration_ms": 45
  }
  ```
- Log levels: `error`, `warn`, `info`, `debug`, `trace`
- Production default: `info`; dev/staging: `debug`
- Correlation ID propagated from HTTP request headers (`X-Request-ID`) through to WebSocket events

**Metrics (Prometheus format):**
Expose a `/metrics` endpoint (via `prom-client` library) with:

- `http_requests_total{method, path, status}` -- counter
- `http_request_duration_seconds{method, path}` -- histogram
- `websocket_connections_active` -- gauge
- `websocket_events_total{event_type}` -- counter
- `station_registrations_total` -- counter
- `items_packed_total{station}` -- counter
- `boxes_closed_total{station}` -- counter
- `session_duration_seconds` -- histogram
- `db_query_duration_seconds{query_type}` -- histogram
- `nodejs_heap_used_bytes` -- gauge (default from prom-client)

**Health Endpoint Enhancement:**
Coordinate with backend design to extend `/health` with:

- Database connection pool stats
- Redis connection status
- Uptime
- Memory usage
- Active WebSocket connections count

**Alerting Rules (coordinate with ops):**

- Pod restart count > 3 in 10 minutes
- Error rate > 5% of total requests over 5 minutes
- WebSocket connection drops > 10% in 5 minutes
- Database query p99 latency > 2 seconds
- Memory usage > 85% of limit for 5 minutes

**Tracing:**

- Add OpenTelemetry SDK (`@opentelemetry/sdk-node`) for distributed tracing
- Auto-instrument Express, HTTP, and database calls
- Export traces to Azure Monitor Application Insights or Jaeger
- Trace context propagated via W3C Trace Context headers

---

## 6. Redis Infrastructure Design

### Current State

Station state is stored in-memory in a JavaScript `Map` within the socket handler. On pod restart or scaling, all station state is lost. This makes multi-replica deployments unreliable since different pods have different views of station state.

### Production Design

**Redis Deployment:**

- Use **Azure Cache for Redis** (managed service) for production
  - SKU: Standard C1 (1 GB, replicated) for production
  - SKU: Basic C0 (250 MB) for dev/staging
  - TLS enabled, access via managed identity or access keys
- For local development: Redis container via docker-compose

**Redis Usage Patterns:**

1. **Station State Store:**
   - Key pattern: `station:{stationId}` -> JSON blob of station state
   - TTL: 24 hours (auto-cleanup of stale stations)
   - Operations: GET, SET, DEL, SCAN for all stations
   - This replaces the in-memory `Map` in socket-handlers.js

2. **Socket.IO Adapter:**
   - Use `@socket.io/redis-adapter` to enable multi-pod WebSocket
   - All Socket.IO events are broadcast through Redis pub/sub
   - Any pod can handle any client connection
   - This is critical for HPA (horizontal scaling) in production

3. **Session Cache:**
   - Cache active user sessions: `session:{userId}` -> session data
   - TTL: 12 hours
   - Prevents duplicate login lookups to database

4. **Azure AD Token Cache:**
   - Key: `token:azuread` -> cached OAuth token
   - TTL: matches token expiry minus 5-minute buffer
   - Shared across all pods (currently each pod caches independently)

**Connection Configuration:**

```
REDIS_URL=rediss://<hostname>:6380  # TLS
REDIS_PASSWORD=<access-key>         # or use managed identity
REDIS_DB=0
REDIS_KEY_PREFIX=packer:
```

**Coordination with Backend Design:**

- Backend specialist owns the Redis client initialization and connection pooling
- Infrastructure provides the Redis instance and connection credentials
- Socket.IO Redis adapter configuration is shared responsibility

---

## 7. Environment and Secrets Management

### Current State

The POC uses a mix of environment variables, ConfigMaps, and inline Kubernetes secrets created in the CI/CD pipeline. The `.env.example` documents expected variables. Secrets are passed as GitHub Actions secrets and injected via `kubectl create secret`.

### Production Design

**Environment Tiers:**

- `local` -- Developer machine, uses `.env` file with SQLite
- `dev` -- AKS dev cluster, uses env vars from ConfigMap + Key Vault
- `staging` -- AKS staging cluster, same Key Vault with staging-prefixed secrets
- `prod` -- AKS prod cluster, separate Key Vault with strict access policies

**Secret Categories:**

| Category             | Examples                                 | Storage                   |
| -------------------- | ---------------------------------------- | ------------------------- |
| Database credentials | DB_HOST, DB_PASSWORD                     | Azure Key Vault           |
| Azure AD OAuth       | CLIENT_ID, CLIENT_SECRET                 | Azure Key Vault           |
| Firebase/FCM         | API_KEY, VAPID_KEY, service account JSON | Azure Key Vault           |
| API keys             | AZURE_SUBSCRIPTION_KEY                   | Azure Key Vault           |
| Build-time only      | VITE_API_BASE_URL                        | GitHub vars (not secrets) |
| Non-sensitive config | PORT, DB_TYPE, AZURE_TENANT              | Kubernetes ConfigMap      |

**Key Vault Integration:**

- One Key Vault per environment (dev, staging, prod)
- Access via Azure Workload Identity (pod-level managed identity)
- `SecretProviderClass` CRD syncs secrets to Kubernetes Secret objects
- Secrets auto-rotate: Key Vault triggers secret refresh without pod restart (via rotation provider)

**ConfigMap Structure:**

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: packing-app-config
data:
  PORT: '3001'
  NODE_ENV: 'production'
  DB_TYPE: 'azuresql'
  LOG_LEVEL: 'info'
  AZURE_TENANT: 'pingbizna.onmicrosoft.com'
  REDIS_DB: '0'
  REDIS_KEY_PREFIX: 'packer:'
  METRICS_ENABLED: 'true'
```

---

## 8. Test Automation Strategy

### Current State

The POC has Vitest for unit/integration tests across three workspaces (shared, packer-app, server). Coverage is moderate. E2E tests via Playwright are defined but disabled in CI due to missing database initialization. No coverage thresholds are enforced.

### Production Design

**Test Pyramid:**

1. **Unit Tests (Vitest):**
   - Coverage threshold enforcement: 70% lines, 60% branches (enforced in CI, fail the build)
   - Add missing edge case tests for time tracking with timezone variations
   - Add tests for WebSocket event handlers (socket-handlers.js) using socket.io mock
   - Workspaces: shared, packer-app, supervisor-app, server

2. **Integration Tests (Vitest + Supertest):**
   - Test API routes with in-memory SQLite database
   - Test database repository operations with real queries
   - Test WebSocket event flow end-to-end (register -> status update -> broadcast)

3. **E2E Tests (Playwright):**
   - Re-enable in CI with proper database initialization:
     - Use SQLite for CI E2E (no external DB dependency)
     - Add `init-sqlite.sql` execution as pre-test setup step
   - Test scenarios:
     - Packer login -> scan item -> close box -> logout
     - Supervisor login -> view dashboard -> send message -> view reports
     - Real-time updates between packer and supervisor sessions
   - Run in CI on Chromium (add Firefox for broader coverage later)
   - Artifact uploads: HTML report, screenshots on failure, video on failure

4. **Security Scanning:**
   - Trivy container scan on every Docker build
   - `npm audit` as part of CI pipeline
   - SARIF output to GitHub Security tab

5. **Performance Tests** (staging only):
   - k6 load tests for API endpoints
   - WebSocket connection scaling tests
   - Target: 50 concurrent stations, < 200ms API p95 latency

**CI Test Pipeline:**

```
PR opened / push to main
  -> Lint (ESLint)
  -> Unit + Integration tests (parallel across workspaces)
  -> Coverage check (fail if below threshold)
  -> Docker build (no push)
  -> Trivy scan
  -> [on main only] E2E tests
```

**Coverage Reporting:**

- Upload to Codecov (already configured in POC)
- PR comments showing coverage diff
- Badge in README showing current coverage percentage

---

## 9. Database Backup and Disaster Recovery

### Current State

No backup strategy exists. The POC supports SQLite (local), PostgreSQL, and Azure SQL. Production targets Azure SQL.

### Production Design

**Azure SQL Backup:**

- Azure SQL has automatic backups (full weekly, differential daily, transaction log every 5-12 minutes)
- Configure geo-redundant backup storage (RA-GRS) for cross-region recovery
- Retention: 35 days for point-in-time restore (PITR)
- Long-term retention (LTR): weekly backups kept for 52 weeks, monthly for 12 months

**Recovery Targets:**

- RPO (Recovery Point Objective): 5 minutes (transaction log backup frequency)
- RTO (Recovery Time Objective): 1 hour (point-in-time restore)

**Disaster Recovery:**

- Active geo-replication to a secondary Azure region
- Failover group for automatic DNS failover
- Application connection string points to failover group listener endpoint
- Test failover quarterly

**Data Retention Policy:**

- Activity logs, API logs, status logs: retain 90 days in primary, archive to cold storage
- Work sessions and snapshots: retain 1 year
- User data: retain for account lifetime plus 30 days after deletion
- Implement automated cleanup job (scheduled via Kubernetes CronJob)

**Coordination with Data Design:**

- Data specialist owns schema, migration scripts, and connection pooling configuration
- Infrastructure provides the Azure SQL instance, backup policies, and failover groups
- Connection string and credentials flow through Key Vault

---

## 10. Network Architecture

### Traffic Flow:

```
Internet
  |
Azure Load Balancer (internal)
  |
Kubernetes Service (ClusterIP or LoadBalancer)
  |
Pod: nginx (port 3001) -> Node.js (port 3002)
  |                            |
  |-- Static assets            |-- REST API
  |-- SPA routing              |-- WebSocket (Socket.IO)
                               |-- Health checks
                               |
                          Redis (Azure Cache)
                          Azure SQL (via failover group)
                          Azure AD (OAuth)
                          Firebase (FCM)
                          MES API (via APIM)
```

**Service Type:**

- Dev/Staging: `LoadBalancer` with internal annotation (existing pattern)
- Prod: Consider migrating to `ClusterIP` + Ingress Controller (nginx-ingress or Azure Application Gateway Ingress Controller) for:
  - TLS termination at the ingress level
  - Path-based routing
  - WAF integration (via Azure Application Gateway)
  - Centralized access logging

**Session Affinity:**

- The existing `ClientIP` session affinity with 3-hour timeout is critical for WebSocket connections
- With Redis adapter for Socket.IO, session affinity becomes less critical but still recommended for performance
- Keep `sessionAffinityConfig.clientIP.timeoutSeconds: 10800` in production

**TLS:**

- TLS termination at the Azure Load Balancer or Ingress Controller level
- Internal traffic (within cluster) does not require TLS (handled by network policies)
- Redis connection uses TLS (port 6380)
- Azure SQL connection uses TLS (enforced by Azure)

**DNS:**

- Internal DNS via Kubernetes Service names
- External DNS via Azure DNS zone with A/CNAME records
- Consider Azure Private DNS for internal service discovery across clusters

---

## Cross-Domain Coordination Summary

| Dependency           | From           | To       | What                                                                           |
| -------------------- | -------------- | -------- | ------------------------------------------------------------------------------ |
| Health endpoints     | Infrastructure | Backend  | Backend implements `/health/live`, `/health/ready` with Redis status           |
| Structured logging   | Infrastructure | Backend  | Backend adopts pino logger with agreed JSON format                             |
| Redis client         | Infrastructure | Backend  | Infrastructure provides Redis, Backend implements client and Socket.IO adapter |
| Database deployment  | Infrastructure | Data     | Infrastructure provides Azure SQL, Data owns schema and migrations             |
| Connection pooling   | Infrastructure | Data     | Data configures pool size, Infrastructure provides connection credentials      |
| Build pipeline       | Infrastructure | Frontend | Frontend defines Vite build config, Infrastructure orchestrates in Docker      |
| Static asset serving | Infrastructure | Frontend | Infrastructure serves via nginx, Frontend defines asset structure              |
| TLS and secrets      | Infrastructure | Security | Security defines certificate requirements, Infrastructure implements           |
| Network policies     | Infrastructure | Security | Security defines access rules, Infrastructure implements as NetworkPolicy      |
| Security scanning    | Infrastructure | Security | Infrastructure runs Trivy/npm audit, Security reviews findings                 |
