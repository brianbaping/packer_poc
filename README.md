# IS-Packer

Warehouse packing management system with real-time station monitoring, barcode-driven packing workflows, supervisor dashboards, and productivity analytics.

Built with the [Proteus-Forge CLI](https://github.com/brianbaping/proteus-forge).

## Architecture

Modular monolith using npm workspaces:

| Workspace | Path | Description |
|-----------|------|-------------|
| `server` | `server/` | Express + Socket.IO backend (port 3002) |
| `@packing/shared` | `packages/shared/` | Shared library (validators, constants, contexts) |
| `packer-app` | `packages/packer-app/` | React SPA for warehouse packers |
| `supervisor-app` | `packages/supervisor-app/` | React SPA for supervisors |

**Backend** — Express.js with a layered architecture (routes → services → repositories → PostgreSQL). Raw SQL via `pg`, no ORM. Zod for runtime validation. Socket.IO for real-time WebSocket events.

**Frontend** — React 18 + Vite 5. Two independent SPAs sharing components and contexts via `@packing/shared`.

**Production** — Single Docker container running nginx (port 80) + Node.js (port 3002) via supervisord. Deployed to Azure Kubernetes Service.

## Tech Stack

- **Runtime:** Node.js 22 LTS
- **Backend:** Express.js, Socket.IO, PostgreSQL 16, Redis (optional)
- **Frontend:** React 18, Vite 5
- **Auth:** JWT access/refresh tokens, bcrypt, role-based (packer/supervisor/admin)
- **Observability:** Pino logging, OpenTelemetry tracing, Prometheus metrics
- **Testing:** Vitest, Playwright, Testing Library
- **CI/CD:** GitHub Actions → Azure Container Registry → AKS

## Quick Start

### Prerequisites

- Node.js 22+
- PostgreSQL 16+ (local or Docker)

### Setup

```bash
# Install dependencies
npm install

# Start PostgreSQL (if using Docker)
docker run -d --name postgres-packer \
  -e POSTGRES_USER=packer \
  -e POSTGRES_PASSWORD=packer_password \
  -e POSTGRES_DB=is_packer \
  -p 5432:5432 postgres:16-alpine

# Create .env from example
cp .env.example .env
# Edit .env with your DATABASE_URL and JWT secrets

# Run database migrations
npm run migrate

# Start the server
npm run dev:server

# Start frontend apps (separate terminals)
npm run dev:packer          # http://localhost:5173
npm run dev:supervisor      # http://localhost:5174
```

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Access token signing key (32+ chars) |
| `JWT_REFRESH_SECRET` | Yes | Refresh token signing key (32+ chars) |
| `PORT` | No | Server port (default: 3002) |
| `REDIS_URL` | No | Redis connection string (falls back to in-memory) |
| `CORS_ALLOWED_ORIGINS` | No | Comma-separated allowed origins |
| `LOG_LEVEL` | No | Pino log level (default: info) |

See `.env.example` for the full list including Azure, Firebase, and MES API configuration.

## Development

```bash
# Run all tests
npm test

# Watch mode
npm run test:watch

# Coverage (70% lines / 60% branches threshold)
npm run test:coverage

# E2E tests (Playwright, auto-starts server)
npm run test:e2e

# Lint and format
npm run lint
npm run format
```

## Key Features

- **Barcode scanning** — Packer stations with barcode-driven workflows
- **Real-time monitoring** — WebSocket-based station status, help requests, and messaging
- **Supervisor dashboard** — Live station grid, analytics, user management
- **Session tracking** — Work sessions with activity snapshots and time breakdowns
- **Error reporting** — Frontend error capture with Firebase Cloud Messaging notifications
- **MES API proxy** — Server-side proxy with Azure AD auth and circuit breaker
- **Data retention** — Automated cleanup of partitioned logs via scheduled cron jobs
- **Health checks** — Kubernetes-compatible `/health/live` and `/health/ready` endpoints

## Database

11 migrations create the `packer` schema with tables for users, work sessions, activity snapshots, status logs, API logs (partitioned), activity logs (partitioned), user settings, refresh tokens, security audit logs, and error reports.

```bash
# Run migrations
npm run migrate

# Migrations run automatically on server startup
```

## Docker

```bash
# Build
docker build -t is-packer .

# Run
docker run -p 80:80 -p 3002:3002 \
  -e DATABASE_URL=postgresql://... \
  -e JWT_SECRET=... \
  -e JWT_REFRESH_SECRET=... \
  is-packer
```

The multi-stage Dockerfile builds frontend assets, installs production dependencies, and packages everything with nginx and supervisord.

## License

Private
