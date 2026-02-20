/**
 * Global setup for integration tests.
 *
 * Spins up PostgreSQL 16 and Redis containers via testcontainers-node,
 * runs database migrations, seeds the test users, and exposes the
 * connection URLs through environment variables so that the application
 * bootstrap can pick them up.
 */

import { GenericContainer, Wait } from 'testcontainers';
import { beforeAll, afterAll } from 'vitest';

/** @type {import('testcontainers').StartedTestContainer} */
let pgContainer;
/** @type {import('testcontainers').StartedTestContainer} */
let redisContainer;

/**
 * Starts the PostgreSQL container.
 * Returns the mapped host port.
 */
async function startPostgres() {
  const container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({
      POSTGRES_USER: 'testuser',
      POSTGRES_PASSWORD: 'testpass',
      POSTGRES_DB: 'is_packer_test',
    })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .withStartupTimeout(60000)
    .start();

  return container;
}

/**
 * Starts the Redis container.
 * Returns the mapped host port.
 */
async function startRedis() {
  const container = await new GenericContainer('redis:7-alpine')
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .withStartupTimeout(30000)
    .start();

  return container;
}

beforeAll(async () => {
  // Start both containers in parallel
  [pgContainer, redisContainer] = await Promise.all([startPostgres(), startRedis()]);

  const pgHost = pgContainer.getHost();
  const pgPort = pgContainer.getMappedPort(5432);
  const redisHost = redisContainer.getHost();
  const redisPort = redisContainer.getMappedPort(6379);

  // Set environment variables for the application code
  process.env.DATABASE_URL = `postgresql://testuser:testpass@${pgHost}:${pgPort}/is_packer_test`;
  process.env.REDIS_URL = `redis://${redisHost}:${redisPort}`;
  process.env.JWT_SECRET = 'integration-test-jwt-secret-key-at-least-32-chars';
  process.env.JWT_REFRESH_SECRET = 'integration-test-refresh-secret-key-at-least-32';
  process.env.JWT_EXPIRES_IN = '15m';
  process.env.JWT_REFRESH_EXPIRES_IN = '8h';
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'silent';
  process.env.PORT = '0'; // Let the OS pick an available port
  process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:3000,http://localhost:5173';
  process.env.FCM_PROJECT_ID = 'test-project';
  process.env.FCM_CLIENT_EMAIL = 'test@test.iam.gserviceaccount.com';
  process.env.FCM_PRIVATE_KEY = 'test-private-key';

  // Run migrations
  const { runMigrations } = await import('../../../server/database/migrate.js');
  await runMigrations(process.env.DATABASE_URL);

  // Seed test data
  const { seedTestData } = await import('../helpers/seed.js');
  await seedTestData(process.env.DATABASE_URL);
}, 120000);

afterAll(async () => {
  // Stop containers
  const stops = [];
  if (pgContainer) {
    stops.push(pgContainer.stop());
  }
  if (redisContainer) {
    stops.push(redisContainer.stop());
  }
  await Promise.all(stops);
}, 30000);
