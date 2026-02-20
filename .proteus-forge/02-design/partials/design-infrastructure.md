# Infrastructure & DevOps Design -- IS Packer Production

## 1. Container Architecture

### 1.1 Multi-Stage Docker Build

The production container retains the POC's proven two-stage build pattern but introduces several hardening and optimization improvements.

**Stage 1: frontend-builder**

- Base image: `node:24-alpine`
- Builds both React SPAs (packer-app, supervisor-app) via Vite
- Accepts `VITE_API_BASE_URL` and `VITE_AZURE_SUBSCRIPTION_KEY` as build args for compile-time frontend configuration
- Uses `npm ci` for deterministic installs from lockfile

**Stage 2: production**

- Base image: `node:24-alpine`
- Installs `nginx` and `supervisor` via apk for process management
- Copies built frontend assets from Stage 1 into Nginx webroot
- Installs server-only production dependencies via `npm ci --workspace=server --omit=dev`
- Copies server source (routes, services, repositories, middleware, websocket, config, database)

**Production Improvements:**

1. **Dedicated nginx.conf file**: Replace the inline `echo`-based nginx config generation with a proper `nginx.conf` file copied into the image. This improves readability, maintainability, and enables templating.
2. **Non-root execution**: Add a dedicated `appuser` user and group. Run both nginx and node processes as non-root. This requires configuring nginx to write pid/temp files to user-writable locations.
3. **Layer optimization**: Order COPY instructions from least to most frequently changing (package.json before source code) to maximize Docker layer cache hits.
4. **Security scanning**: Integrate Trivy or Grype scanning in CI before image push. Fail the pipeline on HIGH/CRITICAL CVEs.
5. **OCI labels**: Retain existing `org.opencontainers.image.*` labels and add `org.opencontainers.image.source` pointing to the repository URL and `org.opencontainers.image.revision` with the commit SHA.
6. **.dockerignore hardening**: Current .dockerignore is good; ensure test files, e2e directory, playwright reports, and coverage output are excluded.

**Image Size Targets:**

| Metric | POC | Production Target |
|--------|-----|-------------------|
| Final image size | ~350MB (estimated) | < 300MB |
| Build stage layers | 6 | 5 (consolidated) |
| Security vulnerabilities | Unscanned | 0 HIGH/CRITICAL |

### 1.2 Process Management Inside Container

The container runs two processes managed by `supervisord`:

1. **nginx** (port 3001) -- serves static frontend assets and reverse-proxies API/WebSocket/health requests to the Node.js backend
2. **node-server** (port 3002) -- Express.js + Socket.IO backend

This is a pragmatic single-container architecture appropriate for the application's scale. Production improvements:

- Configure supervisord to propagate SIGTERM correctly for graceful shutdown
- Add `stopwaitsecs` and `stopsignal` directives for both programs
- Ensure supervisord exits when either critical process fails (via `eventlistener` or priority configuration)
- Add startup dependency ordering: node-server should start before nginx begins accepting traffic

### 1.3 Nginx Configuration

Production nginx config improvements over POC:

- Add `gzip` compression for text/html, application/json, application/javascript, text/css
- Add `Cache-Control` headers for static assets (long TTL for hashed assets, short for index.html)
- Add security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 1; mode=block`
- Configure WebSocket proxy timeouts: `proxy_read_timeout 3600s` and `proxy_send_timeout 3600s` for long-lived Socket.IO connections
- Add `proxy_set_header X-Real-IP $remote_addr` and `X-Forwarded-For` for accurate client IP tracking behind load balancer
- Set `client_max_body_size 10m` to limit request body size
- Add rate limiting at nginx level for `/auth` and `/api/users` endpoints as defense-in-depth

---

## 2. Kubernetes Deployment Design

### 2.1 Kustomize Multi-Environment Structure

Retain and extend the POC's Kustomize overlay pattern:

```
manifests/
  base/
    kustomization.yaml
    namespace.yaml
    serviceaccount.yaml
    configmap.yaml
    deployment.yaml
    service.yaml
    hpa.yaml              # NEW
    pdb.yaml              # NEW
    networkpolicy.yaml    # NEW
  overlays/
    localdev/
      kustomization.yaml
      tagname-patch.yaml
    dev/
      kustomization.yaml
      replicas-patch.yaml
    prod/
      kustomization.yaml
      replicas-patch.yaml
      resources-patch.yaml
      hpa-patch.yaml      # NEW
```

**Key change**: Move from `_template.yaml` files with `envsubst` substitution (used in local `deploy.sh`) to proper Kustomize-native configurations. The CI/CD pipeline already uses `kustomize edit set image` which is the correct approach. Local deployment scripts should also adopt Kustomize overlays directly rather than `envsubst`.

### 2.2 Resource Scaling (Progressive Allocation)

| Environment | Replicas | CPU Request | CPU Limit | Memory Request | Memory Limit |
|-------------|----------|-------------|-----------|----------------|--------------|
| localdev    | 1        | 100m        | 500m      | 256Mi          | 1Gi          |
| dev         | 2        | 100m        | 500m      | 256Mi          | 1Gi          |
| prod        | 3        | 200m        | 1000m     | 512Mi          | 2Gi          |

These values are consistent with the POC. The base deployment defines the localdev defaults; overlays patch upward for dev and prod.

### 2.3 Health Checks and Probes

The POC has liveness and readiness probes but can be improved:

**Liveness Probe** (is the process alive?):
```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 3001
  initialDelaySeconds: 60
  periodSeconds: 15
  timeoutSeconds: 5
  failureThreshold: 3
```
Change from `/` (which hits nginx) to `/health/live` (which hits the Node.js liveness endpoint through nginx proxy). This ensures both nginx and node are responsive.

**Readiness Probe** (can it accept traffic?):
```yaml
readinessProbe:
  httpGet:
    path: /health/ready
    port: 3001
  initialDelaySeconds: 10
  periodSeconds: 5
  timeoutSeconds: 3
  failureThreshold: 3
```
The `/health/ready` endpoint already checks database connectivity, which is the correct readiness signal.

**Startup Probe** (NEW -- allow slow starts):
```yaml
startupProbe:
  httpGet:
    path: /health
    port: 3001
  initialDelaySeconds: 5
  periodSeconds: 5
  timeoutSeconds: 3
  failureThreshold: 30
```
This gives the container up to 155 seconds (5 + 30*5) to start before being killed, protecting against slow database connections on cold start. Once the startup probe succeeds, the liveness and readiness probes take over.

### 2.4 Horizontal Pod Autoscaling (HPA)

New HPA resource for production:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: packing-app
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
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
      - type: Pods
        value: 1
        periodSeconds: 60
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
      - type: Pods
        value: 2
        periodSeconds: 60
```

The HPA is only enabled for prod overlay; dev and localdev use static replica counts. The scale-down stabilization window of 5 minutes prevents flapping during transient load spikes.

### 2.5 Pod Disruption Budget (PDB)

Ensure availability during node maintenance or cluster upgrades:

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: packing-app
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: packing-app
```

For prod, this ensures at least 1 pod remains available during voluntary disruptions.

### 2.6 Network Policies

Restrict traffic to only what is needed:

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: packing-app-network-policy
spec:
  podSelector:
    matchLabels:
      app: packing-app
  policyTypes:
  - Ingress
  - Egress
  ingress:
  - from: []  # Allow from load balancer / any (Azure LB needs this)
    ports:
    - protocol: TCP
      port: 3001
  egress:
  - to: []    # Allow outbound (Azure SQL, FCM, Azure AD, external APIs)
    ports:
    - protocol: TCP
      port: 443
    - protocol: TCP
      port: 1433  # Azure SQL
    - protocol: UDP
      port: 53    # DNS
    - protocol: TCP
      port: 53    # DNS
```

### 2.7 Session Affinity for WebSocket Connections

The POC correctly configures `sessionAffinity: ClientIP` on the Service with a 3-hour timeout (10800 seconds). This is essential because Socket.IO maintains stateful connections.

Production improvement: Consider adding an Ingress Controller (Azure Application Gateway or NGINX Ingress) with WebSocket-aware load balancing using cookie-based affinity, which is more reliable than ClientIP affinity when clients are behind NATs or proxies. For the initial production release, retain ClientIP affinity as it aligns with the internal LoadBalancer deployment pattern.

### 2.8 Service Configuration

Retain the internal Azure LoadBalancer pattern:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: packing-app
  annotations:
    service.beta.kubernetes.io/azure-load-balancer-internal: "true"
spec:
  type: LoadBalancer
  sessionAffinity: ClientIP
  sessionAffinityConfig:
    clientIP:
      timeoutSeconds: 10800
  selector:
    app: packing-app
  ports:
  - protocol: TCP
    name: http
    port: 80
    targetPort: 3001
```

This internal LoadBalancer ensures the application is only accessible within the corporate network / VNet.

---

## 3. CI/CD Pipeline Design

### 3.1 Pipeline Overview

The production pipeline extends the POC's GitHub Actions workflows into a comprehensive Build -> Test -> Scan -> Deploy -> Validate pipeline.

```
                    +------------+
                    | Push/PR    |
                    +-----+------+
                          |
                    +-----v------+
                    | Lint &     |
                    | Type Check |
                    +-----+------+
                          |
              +-----------+-----------+
              |                       |
        +-----v------+        +------v-----+
        | Unit &      |        | Security   |
        | Integration |        | Scan       |
        | Tests       |        | (npm audit)|
        +-----+------+        +------+-----+
              |                       |
              +-----------+-----------+
                          |
                    +-----v------+
                    | Docker     |
                    | Build &    |
                    | Push       |
                    +-----+------+
                          |
                    +-----v------+
                    | Image      |
                    | Security   |
                    | Scan       |
                    +-----+------+
                          |
                    +-----v------+
                    | Deploy to  |
                    | AKS        |
                    +-----+------+
                          |
                    +-----v------+
                    | Health &   |
                    | Smoke Tests|
                    +-----+------+
                          |
                    +-----v------+
                    | E2E Tests  |
                    | (optional) |
                    +------------+
```

### 3.2 Test Workflow (test.yml) -- Improvements

The POC's test workflow runs unit/integration tests. Production improvements:

1. **Re-enable E2E tests**: The POC has E2E tests disabled with the comment "need database initialization script." The solution:
   - Create a CI-specific database initialization step that runs `init-sqlite.sql` before starting the server
   - Set `DB_TYPE=sqlite` in the CI environment
   - Use Playwright's `webServer` configuration to automatically start packer, supervisor, and backend processes
   - Add the SQLite database file path to environment configuration

2. **Add Node.js matrix testing**: Test against Node 20 and Node 22 for forward compatibility.

3. **Add dependency audit step**: Run `npm audit --production` to catch known vulnerabilities.

4. **Coverage enforcement**: Add coverage thresholds as a CI gate:
   - Backend (server): 80% line coverage minimum
   - Frontend (packer-app): 70% line coverage minimum
   - Shared: 70% line coverage minimum
   - Supervisor-app: Initially 0% (new workspace needs tests), target 50% by end of Phase 1

5. **Cache optimization**: Cache `node_modules` and Playwright browsers between runs.

### 3.3 Deploy Workflow (deploy-to-aks.yml) -- Improvements

The POC's deploy workflow is solid. Production improvements:

1. **Docker Buildx with layer caching**: Use GitHub Actions cache for Docker layer caching to speed up builds.

```yaml
- name: Build and push Docker image
  uses: docker/build-push-action@v5
  with:
    context: .
    file: ./Dockerfile
    push: true
    tags: ${{ steps.set-tag.outputs.full }}
    cache-from: type=gha
    cache-to: type=gha,mode=max
    build-args: |
      BUILD_DATE=${{ steps.date.outputs.date }}
      VERSION=${{ steps.set-tag.outputs.tag }}
```

2. **Image security scanning**: Add Trivy scan step after build, before push:

```yaml
- name: Run Trivy vulnerability scanner
  uses: aquasecurity/trivy-action@master
  with:
    image-ref: ${{ steps.set-tag.outputs.full }}
    format: 'sarif'
    output: 'trivy-results.sarif'
    severity: 'CRITICAL,HIGH'
    exit-code: '1'
```

3. **Deployment environments**: Use GitHub Environments for dev and prod with required approvals for prod.

4. **Rollback strategy**:
   - Use `kubectl rollout undo deployment/packing-app` on health check failure
   - Kubernetes deployment strategy: `RollingUpdate` with `maxSurge: 1` and `maxUnavailable: 0` for zero-downtime deployments
   - Maintain last 5 ReplicaSets via `revisionHistoryLimit: 5`

5. **Concurrency**: The POC correctly uses concurrency groups with `cancel-in-progress: false`. Retain this to prevent deployment interruption.

### 3.4 Enhanced Smoke Tests

The POC's health-and-smoke-tests job checks pod readiness, health endpoint, and frontend accessibility. Production enhancements:

1. **API endpoint validation**: Test that `/api/users` returns valid JSON (with appropriate auth once implemented).
2. **WebSocket connectivity test**: Verify Socket.IO handshake completes successfully.
3. **Database connectivity verification**: Confirm `/health/ready` returns `status: ready` (not just `status: ok`).
4. **Response time thresholds**: Health endpoint should respond within 2 seconds.
5. **Supervisor app accessibility**: Test `/supervisor` route returns the supervisor SPA.

### 3.5 Deployment Script Standardization

The POC has several local deployment scripts (`build.sh`, `deploy.sh`, `init.sh`, `init-config.sh`, `init-secrets.sh`, `clean.sh`). Production standardization:

- Consolidate into a single `scripts/` directory
- Add consistent error handling and logging
- Add `--dry-run` flag support
- Remove `envsubst` usage; use Kustomize patches directly
- Add `scripts/validate-env.sh` to check all required environment variables before deployment

---

## 4. Observability Architecture

### 4.1 Structured Logging

The POC uses `console.log` throughout. Production requires structured JSON logging:

**Backend logging standard:**
```json
{
  "timestamp": "2026-02-20T19:15:00.000Z",
  "level": "info",
  "message": "Request completed",
  "correlationId": "uuid-v4",
  "service": "packing-app",
  "method": "GET",
  "path": "/api/users",
  "statusCode": 200,
  "durationMs": 45,
  "userId": "packer1",
  "stationId": "WS-01"
}
```

**Implementation:**
- Replace `console.log` with a structured logger (pino or winston)
- Add correlation ID middleware that generates or extracts `X-Correlation-ID` header
- Propagate correlation IDs through WebSocket events
- Configure log levels per environment: `debug` for localdev, `info` for dev, `warn` for prod
- Log to stdout/stderr (supervisord already routes these correctly)

### 4.2 Application Metrics

Expose Prometheus-format metrics at `/metrics` endpoint:

**Key metrics to collect:**
- `http_requests_total{method, path, status}` -- HTTP request counter
- `http_request_duration_seconds{method, path}` -- Request latency histogram
- `websocket_connections_active` -- Current WebSocket connection gauge
- `websocket_events_total{event}` -- WebSocket event counter
- `database_query_duration_seconds{query}` -- DB query latency histogram
- `database_connections_active` -- Connection pool gauge
- `packer_sessions_active` -- Active packer sessions gauge
- `station_state_changes_total{from, to}` -- Station state transition counter

**Implementation:**
- Use `prom-client` library for Node.js
- Create Express middleware for automatic HTTP metrics
- Add custom metrics in WebSocket handlers and database layer
- Protect `/metrics` endpoint (not exposed through nginx to external clients)

### 4.3 Distributed Tracing

For the initial production release, implement basic request tracing:

- Generate trace IDs at nginx level via `$request_id`
- Pass trace IDs to Node.js via `X-Request-ID` header
- Include trace ID in all log entries for request correlation
- Future: Integrate OpenTelemetry SDK for full distributed tracing with Azure Monitor / Application Insights

### 4.4 Alert Definitions

Define alerts for key failure scenarios:

| Alert Name | Condition | Severity | Action |
|------------|-----------|----------|--------|
| HighErrorRate | HTTP 5xx > 5% of traffic over 5 min | Critical | Page on-call |
| PodCrashLooping | Pod restart count > 3 in 15 min | Critical | Page on-call |
| HighLatency | P95 response time > 2s for 5 min | Warning | Notify team |
| WebSocketDisconnects | Disconnect rate > 10/min for 5 min | Warning | Notify team |
| DatabaseUnhealthy | /health/ready returns 503 for 2 min | Critical | Page on-call |
| HighMemoryUsage | Container memory > 80% limit for 10 min | Warning | Notify team |
| HPAMaxReplicas | HPA at maxReplicas for 15 min | Warning | Review scaling |

### 4.5 Dashboard Templates

Design dashboards for operational visibility:

**Operations Dashboard:**
- Pod count and status (running, pending, failed)
- CPU and memory utilization per pod
- HTTP request rate and error rate
- Response time percentiles (P50, P95, P99)
- Active WebSocket connections

**Application Dashboard:**
- Active packer sessions count
- Station status distribution (active, maintenance, out-of-work, idle)
- Items packed per minute (aggregate)
- Help request rate
- API proxy success/failure rate (external MES calls)

**Database Dashboard:**
- Connection pool utilization
- Query latency distribution
- Slow query log (queries > 500ms)
- Database size and growth rate

---

## 5. Testing Strategy and Coverage Targets

### 5.1 Current State (from POC)

| Workspace | Test Files | Coverage | Status |
|-----------|-----------|----------|--------|
| server (unit) | 8 files | Moderate | Active |
| server (integration) | 12 files | Moderate | Active |
| packer-app (components) | 4 files | Moderate | Active |
| packer-app (utils) | 3 files | Good | Active |
| shared | 3 files | Moderate | Active |
| supervisor-app | 0 files | 0% | Gap |
| E2E (Playwright) | 1 file, 8 tests | N/A | Disabled in CI |

### 5.2 Coverage Targets

| Workspace | Current | Phase 1 Target | Phase 2 Target |
|-----------|---------|----------------|----------------|
| server (services) | ~60% | 80% | 90% |
| server (repositories) | ~70% | 80% | 85% |
| server (routes) | ~50% | 70% | 80% |
| server (websocket) | ~40% | 60% | 75% |
| packer-app | ~50% | 70% | 80% |
| supervisor-app | 0% | 50% | 70% |
| shared | ~60% | 70% | 80% |

### 5.3 Testing Architecture

**Unit Tests (Vitest + v8 coverage):**
- Test individual functions, services, and utilities in isolation
- Mock external dependencies (database, HTTP clients, WebSocket)
- Run in CI on every push/PR
- Framework: Vitest 4.x with v8 coverage provider

**Integration Tests (Vitest + real SQLite):**
- Test repository operations against real SQLite database
- Test HTTP endpoint handlers with supertest
- Test service interactions with real database layer
- Run in CI on every push/PR

**Frontend Component Tests (React Testing Library):**
- Test React component rendering and user interactions
- Use happy-dom for lightweight DOM simulation
- Focus on accessibility (ARIA roles, labels) and user-facing behavior
- Existing packer-app tests are solid; replicate pattern for supervisor-app

**E2E Tests (Playwright):**
- Test critical user workflows end-to-end
- Page Object Model pattern (PackerPage, SupervisorPage)
- Single browser (Chromium) with serial execution (WebSocket state sharing)
- Currently 8 tests covering: login, packing workflow, app loading, health check, session persistence, page titles, load time

**Supervisor-App Test Plan (addressing 0% coverage gap):**
- Priority 1: Login flow and session management hooks
- Priority 2: Station monitoring hook (WebSocket event handling)
- Priority 3: Dashboard component rendering with mock station data
- Priority 4: Modal components (SendMessage, HelpRequest, UserManagement)
- Priority 5: Staffing calculator logic and UI
- Priority 6: Settings management

### 5.4 E2E in CI -- Database Initialization Fix

The POC has E2E tests disabled because they need database initialization. The solution:

1. Add a `scripts/init-test-db.sh` script that:
   - Sets `DB_TYPE=sqlite`
   - Creates the SQLite database in a temp directory
   - Runs `init-sqlite.sql` to create schema and seed test data
   - Exports `DATABASE_PATH` environment variable

2. Update Playwright config to use CI-specific server commands:
   ```javascript
   webServer: [
     {
       command: process.env.CI
         ? 'DB_TYPE=sqlite node server/server.js'
         : 'npm run dev:server',
       ...
     }
   ]
   ```

3. In CI workflow:
   ```yaml
   - name: Initialize test database
     run: node -e "require('./server/db-wrapper').initialize()"
     env:
       DB_TYPE: sqlite
   ```

### 5.5 Test Workspace Commands

Retain the POC's workspace test commands and add supervisor-app:

```json
{
  "test:shared": "vitest run --workspace=shared",
  "test:packer": "vitest run --workspace=packer-app",
  "test:supervisor": "vitest run --workspace=supervisor-app",
  "test:server": "vitest run --workspace=server",
  "test:e2e": "playwright test",
  "test:coverage": "vitest run --coverage",
  "test:ci": "vitest run --coverage --reporter=json --reporter=default"
}
```

Update `vitest.workspace.js` to include supervisor-app once tests exist:
```javascript
export default defineWorkspace([
  'packages/shared',
  'packages/packer-app',
  'packages/supervisor-app',  // Uncomment when tests added
  'server',
]);
```

---

## 6. Environment Management

### 6.1 Environment Matrix

| Setting | localdev | dev | prod |
|---------|----------|-----|------|
| DB_TYPE | sqlite | azuresql | azuresql |
| Replicas | 1 | 2 | 3-8 (HPA) |
| Log Level | debug | info | warn |
| CORS Origin | * | internal domains | internal domains |
| Rate Limit | relaxed | moderate | strict |
| Image Tag | localdev | commit SHA | release tag |
| Registry | local | Docker Hub | Docker Hub |
| AKS Cluster | docker-desktop | dev cluster | prod cluster |

### 6.2 Configuration Hierarchy

1. **Kubernetes ConfigMap** (`packing-app-config`): Non-sensitive, environment-specific values (PORT, DB_TYPE, AZURE_TENANT, API hosts, log level)
2. **Kubernetes Secret** (`packing-app`): Sensitive values (Azure credentials, Firebase keys, database passwords, API keys)
3. **Docker build args**: Frontend build-time values (VITE_API_BASE_URL, VITE_AZURE_SUBSCRIPTION_KEY)
4. **Container environment**: Runtime values injected from ConfigMap and Secret references in deployment manifest

### 6.3 Environment Promotion

- `localdev`: Developer builds and deploys locally via `init.sh` / `deploy.sh`
- `dev`: Automatic deployment on push to `main` branch via GitHub Actions
- `prod`: Manual trigger via `workflow_dispatch` with required approval gate in GitHub Environment

---

## 7. Secret Management Integration

### 7.1 Current State (POC)

The POC manages secrets in two ways:
1. **CI/CD**: GitHub Actions creates Kubernetes Secrets inline from GitHub Secrets/Variables (26 individual `--from-literal` values)
2. **Local**: `init-secrets.sh` creates Kubernetes Secret from `.env` file

### 7.2 Production Improvements

1. **Azure Key Vault integration**: Move from inline secret creation to Azure Key Vault with CSI driver:
   - Store all secrets in Azure Key Vault
   - Use Azure Workload Identity (already configured via `packing-app-sa` ServiceAccount) to authenticate
   - Mount secrets as volumes or sync to Kubernetes Secrets via SecretProviderClass
   - This eliminates secrets in GitHub Actions and enables centralized rotation

2. **Secret rotation strategy**:
   - Azure AD client secrets: Rotate every 90 days
   - Database passwords: Rotate every 90 days
   - Firebase credentials: Rotate when compromised
   - API subscription keys: Rotate per organizational policy

3. **Secret separation**: Split the monolithic `packing-app` Secret into logical groups:
   - `packing-app-azure-ad` -- Azure AD authentication credentials
   - `packing-app-database` -- Database connection credentials
   - `packing-app-firebase` -- Firebase/FCM credentials
   - `packing-app-api` -- API keys and subscription keys

4. **File-based credentials**: The POC's `firebase-admin-key.json` file should be stored in Azure Key Vault and mounted as a volume, not baked into the image or stored in environment variables.

---

## 8. Migration Notes from POC

### 8.1 What to Retain As-Is

- Multi-stage Docker build pattern (frontend-builder + production)
- Kustomize base/overlay structure for multi-environment support
- ClientIP session affinity on Service
- Azure Workload Identity configuration
- Health check endpoints (/health, /health/ready, /health/live)
- Vitest configuration with v8 coverage
- Playwright Page Object Model pattern

### 8.2 What to Improve

| Area | POC State | Production Change |
|------|-----------|-------------------|
| Docker nginx config | Inline echo commands | Proper nginx.conf file |
| Container user | root | Non-root appuser |
| Health check probe paths | Liveness on `/` | Liveness on `/health/live` |
| Startup probe | Missing | Add startup probe |
| HPA | Missing | Add for prod |
| PDB | Missing | Add for prod |
| Network Policy | Missing | Add ingress/egress restrictions |
| Docker layer caching | None in CI | GitHub Actions cache |
| Image scanning | None | Trivy in pipeline |
| E2E in CI | Disabled | Re-enable with SQLite init |
| Supervisor-app tests | 0% coverage | New test suite |
| Logging | console.log | Structured JSON (pino) |
| Metrics | None | Prometheus /metrics endpoint |
| Secrets | Inline in CI | Azure Key Vault CSI |
| Deployment strategy | Default | RollingUpdate with maxUnavailable: 0 |
| Rollback | Manual | Automatic on health check failure |

### 8.3 Migration Priority

1. **P0 (Launch blockers)**: Non-root container, startup probe, proper nginx.conf, E2E re-enablement
2. **P1 (Week 1)**: Structured logging, image scanning, Docker layer caching, deployment strategy
3. **P2 (Week 2)**: HPA, PDB, network policies, supervisor-app tests
4. **P3 (Month 1)**: Prometheus metrics, alert definitions, Azure Key Vault integration, dashboards

---

## 9. Deployment Strategy

### 9.1 Rolling Update Configuration

```yaml
spec:
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  revisionHistoryLimit: 5
```

This ensures zero-downtime deployments: a new pod must be ready before an old pod is terminated.

### 9.2 Rollback Procedure

**Automatic rollback** (in CI pipeline):
```yaml
- name: Rollback on failure
  if: failure()
  run: |
    kubectl rollout undo deployment/packing-app -n ${{ env.NAMESPACE }}
    kubectl rollout status deployment/packing-app -n ${{ env.NAMESPACE }} --timeout=5m
```

**Manual rollback**:
```bash
# View rollout history
kubectl rollout history deployment/packing-app -n packing-app

# Rollback to previous version
kubectl rollout undo deployment/packing-app -n packing-app

# Rollback to specific revision
kubectl rollout undo deployment/packing-app --to-revision=3 -n packing-app
```

### 9.3 WebSocket Connection Draining

When pods are terminated during a rolling update, active WebSocket connections will be dropped. Mitigation:

1. Configure `terminationGracePeriodSeconds: 60` on the pod spec
2. Add a `preStop` lifecycle hook that sends a "server-shutting-down" event to all connected clients
3. Clients reconnect automatically via Socket.IO's built-in reconnection logic
4. Session affinity routes reconnecting clients to the same pod (if still alive) or a new pod

---

## 10. Cross-Domain Coordination Requirements

### Backend Domain
- Health check endpoints must conform to the `/health`, `/health/ready`, `/health/live` contract
- Structured logging format must be agreed upon (JSON schema with correlation IDs)
- Metrics collection points must be instrumented in Express middleware and Socket.IO handlers

### Data Domain
- Database migration must be automated in CI/CD (run schema init before E2E tests)
- Connection pool configuration must be exposed as environment variables for tuning
- Database health must be queryable via the readiness probe

### Security Domain
- All secrets must be injected via Kubernetes Secrets (never baked into images)
- Container must run as non-root
- Image must pass vulnerability scanning before deployment
- Network policies must restrict pod-to-pod communication

### Frontend Domain
- Vite build output must be optimized (code splitting, tree shaking, asset hashing)
- Static assets must have proper cache headers (via nginx configuration)
- Frontend build-time environment variables (VITE_*) must be documented and validated
