'use strict';

/**
 * Rate Limit Middleware
 *
 * Redis-backed rate limiters using express-rate-limit + rate-limit-redis.
 * Tiers: auth (5/15min), user creation (10/hr), token refresh (10/15min),
 * error reporting (20/15min), general API (100/15min).
 */

const rateLimit = require('express-rate-limit');

/**
 * Create a rate limiter factory.
 * @param {Object} [redis] - RedisService instance (optional; falls back to memory)
 * @param {Object} [auditService] - SecurityAuditService instance (optional)
 * @returns {Object} Named rate limiter middlewares
 */
function createRateLimiters(redis, auditService) {
  // If Redis store is available, use it; otherwise fall back to memory store
  let storeFactory = undefined;
  if (redis && !redis.isInMemoryMode && redis._client) {
    try {
      const RedisStore = require('rate-limit-redis');
      storeFactory = (prefix) =>
        new RedisStore.default({
          sendCommand: (...args) => redis._client.call(...args),
          prefix: `rl:${prefix}:`,
        });
    } catch {
      // Fall back to memory store if rate-limit-redis not available
    }
  }

  function makeHandler(limiterName) {
    return (req, res) => {
      if (auditService) {
        const { AUDIT_EVENT_TYPES } = require('../services/security-audit.service');
        auditService.log({
          eventType: AUDIT_EVENT_TYPES.RATE_LIMIT_HIT,
          username: req.user?.username,
          ipAddress: req.ip,
          details: { limiter: limiterName, path: req.path },
        });
      }
      res.status(429).json({
        error: 'Too Many Requests',
        retryAfter: res.getHeader('Retry-After'),
      });
    };
  }

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    store: storeFactory ? storeFactory('auth') : undefined,
    handler: makeHandler('auth'),
  });

  const userCreationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: storeFactory ? storeFactory('user-create') : undefined,
    handler: makeHandler('userCreation'),
  });

  const tokenRefreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: storeFactory ? storeFactory('token-refresh') : undefined,
    handler: makeHandler('tokenRefresh'),
  });

  const errorReportingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    store: storeFactory ? storeFactory('error-report') : undefined,
    handler: makeHandler('errorReporting'),
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    store: storeFactory ? storeFactory('api') : undefined,
    handler: makeHandler('api'),
  });

  return {
    authLimiter,
    userCreationLimiter,
    tokenRefreshLimiter,
    errorReportingLimiter,
    apiLimiter,
  };
}

module.exports = createRateLimiters;
