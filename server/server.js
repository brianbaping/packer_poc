'use strict';

/**
 * Server Bootstrap
 *
 * Main entry point orchestrating initialization in correct dependency order.
 * Express app with all middleware and routes. Socket.IO with Redis adapter.
 * Graceful shutdown on SIGTERM/SIGINT.
 */

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');

// ---------------------------------------------------------------
// 1. Configuration
// ---------------------------------------------------------------
const ConfigurationService = require('./config/app-config');

async function start() {
  const config = new ConfigurationService();
  await config.initialize();

  // ---------------------------------------------------------------
  // 2. Observability (must be early — many services depend on logger)
  // ---------------------------------------------------------------
  const { logger: _logger, createChildLogger } = require('./observability/logger');
  const { initTracing, shutdownTracing } = require('./observability/tracing');
  const { metricsHandler } = require('./observability/metrics');

  initTracing();

  const log = createChildLogger({ module: 'bootstrap' });
  log.info('Starting is-packer server...');

  // ---------------------------------------------------------------
  // 3. Database migration
  // ---------------------------------------------------------------
  let runMigrations;
  try {
    const migrate = require('./database/migrate');
    runMigrations = migrate.runMigrations || migrate;
  } catch {
    log.warn('Migration runner not available — skipping migrations');
  }

  if (runMigrations) {
    try {
      const dbUrl = config.get('DATABASE_URL');
      if (dbUrl) {
        await runMigrations(dbUrl);
        log.info('Database migrations complete');
      }
    } catch (err) {
      log.fatal({ err: err.message }, 'Database migration failed — aborting');
      process.exit(1);
    }
  }

  // ---------------------------------------------------------------
  // 4. Database service
  // ---------------------------------------------------------------
  let db;
  try {
    const { DatabaseService } = require('./database/db');
    const dbUrl = config.get('DATABASE_URL');
    db = new DatabaseService(dbUrl, createChildLogger({ module: 'database' }));
    if (typeof db.initialize === 'function') {
      await db.initialize();
    }
    log.info('Database initialized');
  } catch {
    log.warn('DatabaseService not available — running without database');
    db = {
      query: async () => ({ rows: [] }),
      healthCheck: async () => ({ healthy: false, latencyMs: 0 }),
    };
  }

  // ---------------------------------------------------------------
  // 5. Redis service
  // ---------------------------------------------------------------
  let redis;
  try {
    const { RedisService } = require('./database/redis');
    const redisUrl = config.get('REDIS_URL');
    redis = new RedisService(redisUrl, createChildLogger({ module: 'redis' }));
    if (typeof redis.initialize === 'function') {
      await redis.initialize();
    }
    log.info('Redis initialized');
  } catch {
    log.warn('RedisService not available — using in-memory fallback');
    redis = {
      isInMemoryMode: true,
      get: async () => null,
      set: async () => {},
      del: async () => {},
      healthCheck: async () => ({ healthy: false, latencyMs: 0 }),
    };
  }

  // ---------------------------------------------------------------
  // 6. Repositories
  // ---------------------------------------------------------------
  let userRepo, sessionRepo, activityRepo, snapshotRepo;
  try {
    const { UserRepository } = require('./repositories/user.repository');
    userRepo = new UserRepository(db, redis);
  } catch {
    userRepo = createStubRepo('UserRepository');
  }

  try {
    const { SessionRepository } = require('./repositories/session.repository');
    sessionRepo = new SessionRepository(db);
  } catch {
    sessionRepo = createStubRepo('SessionRepository');
  }

  try {
    const { ActivityRepository } = require('./repositories/activity.repository');
    activityRepo = new ActivityRepository(db);
  } catch {
    activityRepo = createStubRepo('ActivityRepository');
  }

  try {
    const { SnapshotRepository } = require('./repositories/snapshot.repository');
    snapshotRepo = new SnapshotRepository(db);
  } catch {
    snapshotRepo = createStubRepo('SnapshotRepository');
  }

  // ---------------------------------------------------------------
  // 7. Services (in dependency order)
  // ---------------------------------------------------------------
  const { SecurityAuditService } = require('./services/security-audit.service');
  const auditService = new SecurityAuditService(db);

  const FcmTokenService = require('./services/fcm-token.service');
  const fcmTokenService = new FcmTokenService({
    projectId: config.get('FCM_PROJECT_ID', ''),
    privateKey: (config.get('FCM_PRIVATE_KEY', '') || '').replace(/\\n/g, '\n'),
    clientEmail: config.get('FCM_CLIENT_EMAIL', ''),
  });

  const AzureAdTokenService = require('./services/azure-ad-token.service');
  const azureAdTokenService = new AzureAdTokenService({
    tenantId: config.get('AZURE_AD_TENANT_ID', ''),
    clientId: config.get('AZURE_AD_CLIENT_ID', ''),
    clientSecret: config.get('AZURE_AD_CLIENT_SECRET', ''),
    scope: config.get('AZURE_AD_SCOPE', ''),
    redis,
  });

  const { NotificationService } = require('./services/notification.service');
  const notificationService = new NotificationService(fcmTokenService, activityRepo);

  const AuthService = require('./services/auth.service');
  const authService = new AuthService({
    userRepo,
    db,
    redis,
    auditService,
    config,
  });

  const TimeTrackingService = require('./services/time-tracking.service');
  const timeTrackingService = new TimeTrackingService();

  const SessionService = require('./services/session.service');
  const sessionService = new SessionService(
    sessionRepo,
    activityRepo,
    snapshotRepo,
    timeTrackingService
  );

  const StationStateService = require('./services/station-state.service');
  const stationStateService = new StationStateService(redis);

  const HealthService = require('./services/health.service');
  const healthService = new HealthService({ db, redis, config });

  // ---------------------------------------------------------------
  // 8. Build Express app
  // ---------------------------------------------------------------
  const app = express();

  // Security headers
  const createSecurityHeaders = require('./middleware/security-headers.middleware');
  app.use(createSecurityHeaders());

  // CORS
  const createCorsMiddleware = require('./middleware/cors.middleware');
  app.use(createCorsMiddleware(config));

  // Body parsing
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Correlation ID
  const { correlationIdMiddleware } = require('./middleware/request-logger.middleware');
  app.use(correlationIdMiddleware());

  // Rate limiters
  const createRateLimiters = require('./middleware/rate-limit.middleware');
  const { authLimiter, userCreationLimiter, tokenRefreshLimiter, errorReportingLimiter } =
    createRateLimiters(redis, auditService);

  // Auth middleware factory
  const { createAuthenticate } = require('./middleware/auth.middleware');
  const authenticate = createAuthenticate(authService);

  // ---------------------------------------------------------------
  // 9. Register routes
  // ---------------------------------------------------------------
  const createAuthRoutes = require('./routes/auth.routes');
  app.use(
    '/auth',
    createAuthRoutes({ authService, auditService, authLimiter, tokenRefreshLimiter })
  );

  const createHealthRoutes = require('./routes/health.routes');
  app.use('/health', createHealthRoutes(healthService));

  // Metrics endpoint
  app.get('/metrics', metricsHandler);

  // Error reporting (no auth)
  const createErrorReportRoutes = require('./routes/error-report.routes');
  app.use(
    '/report-issue',
    createErrorReportRoutes({ db, notificationService, errorReportingLimiter })
  );

  // Protected API routes
  const createUserRoutes = require('./routes/users.routes');
  app.use(
    '/api/users',
    createUserRoutes({ userRepo, auditService, authenticate, userCreationLimiter })
  );

  const createReportsRoutes = require('./routes/reports.routes');
  app.use('/api/reports', createReportsRoutes({ sessionRepo, userRepo, authenticate }));

  const createLogsRoutes = require('./routes/logs.routes');
  app.use('/api/logs', createLogsRoutes({ activityRepo, authenticate }));

  const createAuditRoutes = require('./routes/audit.routes');
  app.use('/api/audit-logs', createAuditRoutes({ auditService, authenticate }));

  const createMesProxyRoutes = require('./routes/mes-proxy.routes');
  app.use('/api/services', createMesProxyRoutes({ azureAdTokenService, config, authenticate }));

  // Error handler (must be last)
  const { errorHandler } = require('./middleware/error-handler.middleware');
  app.use(errorHandler);

  // ---------------------------------------------------------------
  // 10. HTTP server + Socket.IO
  // ---------------------------------------------------------------
  const httpServer = http.createServer(app);

  const corsOrigins = config.get('CORS_ALLOWED_ORIGINS', '*');
  const io = new Server(httpServer, {
    cors: {
      origin: corsOrigins === '*' ? '*' : corsOrigins.split(',').map((o) => o.trim()),
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // Socket.IO Redis adapter (optional)
  try {
    if (redis && !redis.isInMemoryMode && redis._client) {
      const { createAdapter } = require('socket.io-redis');
      io.adapter(createAdapter(redis._client, redis._client.duplicate()));
      log.info('Socket.IO Redis adapter configured');
    }
  } catch {
    log.warn('Socket.IO Redis adapter not available — using in-memory');
  }

  // WebSocket auth middleware
  const {
    createWebSocketAuthMiddleware,
    createEventAuthMiddleware,
  } = require('./middleware/websocket-auth.middleware');
  io.use(createWebSocketAuthMiddleware(authService, auditService));

  // Socket handlers
  const registerSocketHandlers = require('./websocket/socket-handlers');
  registerSocketHandlers(io, {
    sessionService,
    activityRepo,
    stationStateService,
    createEventAuthMiddleware,
  });

  // ---------------------------------------------------------------
  // 11. Startup tasks
  // ---------------------------------------------------------------
  await sessionService.closeUnclosedSessions();

  // Data retention scheduling (optional)
  try {
    const { RetentionService } = require('./services/retention.service');
    const retentionService = new RetentionService(activityRepo, snapshotRepo, db);
    retentionService.schedule();
    log.info('Data retention scheduled');
  } catch {
    log.warn('RetentionService not available — retention not scheduled');
  }

  // ---------------------------------------------------------------
  // 12. Start listening
  // ---------------------------------------------------------------
  const PORT = config.get('PORT', '3002');
  httpServer.listen(PORT, () => {
    log.info({ port: PORT }, 'Server listening');
  });

  // ---------------------------------------------------------------
  // 13. Graceful shutdown
  // ---------------------------------------------------------------
  async function shutdown(signal) {
    log.info({ signal }, 'Shutting down gracefully...');

    // Stop accepting new connections
    httpServer.close();

    // Close Socket.IO
    io.close();

    // Close DB and Redis
    try {
      if (db && typeof db.shutdown === 'function') {
        await db.shutdown();
      }
    } catch {
      /* ignore */
    }

    try {
      if (redis && typeof redis.shutdown === 'function') {
        await redis.shutdown();
      }
    } catch {
      /* ignore */
    }

    await shutdownTracing();

    log.info('Shutdown complete');
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { app, httpServer, io };
}

// ---------------------------------------------------------------
// Stub repo helper (for when data layer modules aren't available)
// ---------------------------------------------------------------
function createStubRepo(name) {
  const handler = {
    get: (_target, prop) => {
      if (typeof prop === 'string') {
        return async () => {
          const { createChildLogger } = require('./observability/logger');
          createChildLogger({ module: 'stub' }).warn(
            `${name}.${prop}() called but ${name} not available`
          );
          return prop.startsWith('find') ? [] : null;
        };
      }
    },
  };
  return new Proxy({}, handler);
}

// Start the server
start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});

module.exports = { start };
