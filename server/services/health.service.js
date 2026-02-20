'use strict';

/**
 * Health Check Service
 *
 * Aggregates health of database, Redis, and service accounts.
 */

class HealthService {
  /**
   * @param {Object} opts
   * @param {Object} opts.db - DatabaseService
   * @param {Object} opts.redis - RedisService
   * @param {Object} opts.config - ConfigurationService
   */
  constructor({ db, redis, config }) {
    this._db = db;
    this._redis = redis;
    this._config = config;
    this._startTime = Date.now();
  }

  /**
   * Check database health.
   * @returns {Promise<{healthy: boolean, latencyMs: number}>}
   */
  async checkDatabase() {
    try {
      if (this._db && typeof this._db.healthCheck === 'function') {
        return await this._db.healthCheck();
      }
      return { healthy: false, latencyMs: 0 };
    } catch {
      return { healthy: false, latencyMs: 0 };
    }
  }

  /**
   * Check Redis health.
   * @returns {Promise<{healthy: boolean, latencyMs: number}>}
   */
  async checkRedis() {
    try {
      if (this._redis && typeof this._redis.healthCheck === 'function') {
        return await this._redis.healthCheck();
      }
      return { healthy: false, latencyMs: 0 };
    } catch {
      return { healthy: false, latencyMs: 0 };
    }
  }

  /**
   * Check service account configuration.
   * @returns {{configured: boolean}}
   */
  checkServiceAccounts() {
    const fcmEmail = this._config.get('FCM_CLIENT_EMAIL');
    return { configured: !!fcmEmail };
  }

  /**
   * Get overall status.
   * @returns {Promise<{healthy: boolean, checks: Object, uptime: number}>}
   */
  async getStatus() {
    const [dbCheck, redisCheck] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);

    const serviceAccounts = this.checkServiceAccounts();
    const uptime = Math.floor((Date.now() - this._startTime) / 1000);

    return {
      healthy: dbCheck.healthy && redisCheck.healthy,
      uptime,
      checks: {
        database: dbCheck,
        redis: redisCheck,
        serviceAccounts,
      },
    };
  }
}

module.exports = HealthService;
