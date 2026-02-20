# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

This is a Proteus Forge-managed production repository. The source POC is read-only reference material.
All production code is built here by coordinated AI agent teams.

## Proteus Forge Context

- This repo was created by `proteus-forge new`
- Pipeline artifacts are in `.proteus-forge/`
- Do not manually edit files in `.proteus-forge/` unless you know what you're doing
- Human-editable artifacts: `.proteus-forge/02-design/design.md`, `.proteus-forge/03-plan/plan.md`

## Common Commands

```bash
# Install dependencies
npm install

# Dev servers (run separately in different terminals)
npm run dev:server          # Backend API on :3002
npm run dev:packer          # Packer React app (Vite)
npm run dev:supervisor      # Supervisor React app (Vite)

# Build
npm run build:shared        # Build shared library first (other builds depend on it)
npm run build:all           # Build all workspaces

# Tests
npm test                    # Run all unit tests (Vitest)
npm run test:watch          # Watch mode
npm run test:coverage       # With coverage (70% lines, 60% functions/branches threshold)
npx vitest run server       # Run only server workspace tests
npx vitest run packer-app   # Run only packer-app workspace tests
npx vitest run -t "test name pattern"  # Run tests matching a pattern
npm run test:integration    # Integration tests (needs DB/Redis)
npm run test:e2e            # Playwright E2E tests (auto-starts server on :3002)

# Lint & Format
npm run lint                # ESLint (--max-warnings 0, zero tolerance)
npm run format              # Prettier write
npm run format:check        # Prettier check only

# Database
npm run migrate             # Run PostgreSQL migrations
```

## Architecture

**Monolith** — single Docker container running nginx (port 80) + Node.js (port 3002) via supervisord.

### npm Workspaces

| Workspace         | Path                       | Description                                          |
| ----------------- | -------------------------- | ---------------------------------------------------- |
| `server`          | `server/`                  | Express + Socket.IO backend                          |
| `@packing/shared` | `packages/shared/`         | Shared library (validators, constants, utils)        |
| `packer-app`      | `packages/packer-app/`     | React SPA for warehouse packers                      |
| `supervisor-app`  | `packages/supervisor-app/` | React SPA for supervisors (served at `/supervisor/`) |

### Backend (`server/`)

Layered architecture with raw SQL (no ORM):

- `routes/` — Express route handlers (HTTP endpoints)
- `services/` — Business logic layer
- `repositories/` — Data access layer (PostgreSQL queries via `pg`)
- `websocket/` — Socket.IO event handlers for real-time features
- `middleware/` — Auth (JWT), rate limiting, error handling, request logging
- `config/` — Configuration loading (env vars, Azure App Configuration)
- `database/` — PostgreSQL and Redis connection management
- `observability/` — Pino logging, OpenTelemetry tracing, Prometheus metrics

Key services: authentication (JWT access+refresh tokens), authorization (roles: packer/supervisor/admin), session lifecycle, station state (Redis-backed), MES API proxy, error reporting, notifications (FCM).

### Frontend (`packages/`)

React 18 + Vite 5. Both apps use Socket.IO client for real-time updates. `@packing/shared` must be built before the apps (`npm run build:shared`).

### Database

PostgreSQL 16 with migrations in `migrations/`. Schema includes: users, refresh_tokens, user_settings, work_sessions, activity_snapshots, status_logs, api_logs (partitioned), activity_logs (partitioned), security_audit_log, error_reports.

Redis for station state (24h TTL), Socket.IO adapter (multi-pod pub/sub), and rate limiting.

### Testing

- **Unit tests**: Vitest with workspaces — server tests use `node` environment, frontend tests use `happy-dom`. Tests live in `__tests__/` directories or `*.test.{js,jsx}` files.
- **Integration tests**: `tests/integration/` — requires running PostgreSQL and Redis.
- **E2E tests**: `tests/e2e/` — Playwright (Chromium only), auto-starts server.

### Deployment

Docker multi-stage build → Azure Container Registry → Azure Kubernetes Service (Kustomize overlays for dev/staging/prod). GitHub Actions CI runs lint, test, Docker build, Trivy scan, and npm audit.

## Code Conventions

- Node.js 22 LTS (`.nvmrc`)
- JavaScript only (no TypeScript) — both server and frontend
- Zod for runtime schema validation instead of TypeScript types
- `prefer-const`, `no-var`, `eqeqeq: always` enforced by ESLint
- Prettier: 100 char width, single quotes, trailing commas (ES5), semicolons
- Unused function params prefixed with `_` (e.g., `_req`)
