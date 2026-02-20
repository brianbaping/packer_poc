'use strict';

const { Pool } = require('pg');

/**
 * DatabaseService — wraps pg.Pool for PostgreSQL connection management.
 *
 * Features:
 * - Connection pool (max 20, min 2, idle 30s, connection timeout 5s, statement_timeout 30s)
 * - query(sql, params) returning { rows }
 * - withTransaction(fn) with automatic BEGIN/COMMIT/ROLLBACK
 * - healthCheck() returning { healthy, latencyMs }
 * - initialize() with exponential backoff retry (1s base, 30s cap, 10 attempts)
 * - shutdown() calling pool.end()
 */
class DatabaseService {
  /**
   * @param {string} databaseUrl - PostgreSQL connection string
   * @param {object} [logger] - pino-compatible logger instance
   */
  constructor(databaseUrl, logger, PoolClass) {
    this._databaseUrl = databaseUrl;
    this._logger = logger || console;
    this._pool = null;
    this._PoolClass = PoolClass || Pool;
  }

  /**
   * Initialize the connection pool with exponential backoff retry.
   * @param {number} [maxRetries=10] - maximum number of connection attempts
   * @returns {Promise<void>}
   */
  async initialize(maxRetries = 10) {
    const baseDelay = 1000; // 1 second
    const maxDelay = 30000; // 30 seconds

    this._pool = new this._PoolClass({
      connectionString: this._databaseUrl,
      max: 20,
      min: 2,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 30000,
    });

    this._pool.on('error', (err) => {
      this._logger.error({ err }, 'Unexpected database pool error');
    });

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const client = await this._pool.connect();
        client.release();
        this._logger.info('Database connection established');
        return;
      } catch (err) {
        if (attempt === maxRetries) {
          this._logger.error(
            { err, attempt },
            'Failed to connect to database after maximum retries'
          );
          throw err;
        }
        const delay = Math.min(baseDelay * Math.pow(2, attempt - 1), maxDelay);
        this._logger.warn(
          { attempt, maxRetries, nextRetryMs: delay },
          'Database connection failed, retrying...'
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * Execute a parameterized query.
   * @param {string} sql - SQL with $1..$n placeholders
   * @param {any[]} [params=[]] - parameter values
   * @returns {Promise<{rows: any[]}>}
   */
  async query(sql, params = []) {
    if (!this._pool) {
      throw new Error('DatabaseService not initialized. Call initialize() first.');
    }
    const result = await this._pool.query(sql, params);
    return result;
  }

  /**
   * Execute a function within a database transaction.
   * Rolls back on error and re-throws.
   * @param {(client: {query: Function}) => Promise<T>} fn - function receiving a transaction client
   * @returns {Promise<T>}
   * @template T
   */
  async withTransaction(fn) {
    if (!this._pool) {
      throw new Error('DatabaseService not initialized. Call initialize() first.');
    }
    const client = await this._pool.connect();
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

  /**
   * Check database health by executing SELECT 1.
   * @returns {Promise<{healthy: boolean, latencyMs: number}>}
   */
  async healthCheck() {
    const start = Date.now();
    try {
      await this.query('SELECT 1');
      return { healthy: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start };
    }
  }

  /**
   * Gracefully shut down the connection pool.
   * @returns {Promise<void>}
   */
  async shutdown() {
    if (this._pool) {
      await this._pool.end();
      this._logger.info('Database pool closed');
      this._pool = null;
    }
  }
}

module.exports = { DatabaseService };
