'use strict';

const path = require('path');

/**
 * Migration Runner
 * Wraps node-pg-migrate to run database migrations programmatically on startup.
 */

/**
 * Run all pending database migrations.
 * @param {string} databaseUrl - PostgreSQL connection string
 * @param {object} [logger] - pino-compatible logger instance
 * @returns {Promise<void>}
 */
async function runMigrations(databaseUrl, logger) {
  const log = logger || console;

  log.info('Starting database migrations...');

  try {
    const { default: migrate } = await import('node-pg-migrate');

    await migrate({
      databaseUrl,
      migrationsTable: 'pgmigrations',
      dir: path.join(__dirname, '../../migrations'),
      direction: 'up',
      count: Infinity,
      // eslint-disable-next-line no-console
      log: log.info ? log.info.bind(log) : console.log,
    });

    log.info('Database migrations completed successfully');
  } catch (err) {
    log.error({ err }, 'Database migration failed');
    throw err;
  }
}

// Support being called directly from CLI: node server/database/migrate.js
if (require.main === module) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    // eslint-disable-next-line no-console
    console.error('DATABASE_URL environment variable is required');
    process.exit(1);
  }
  runMigrations(databaseUrl)
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

module.exports = { runMigrations };
