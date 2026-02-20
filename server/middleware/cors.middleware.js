'use strict';

/**
 * CORS Middleware
 *
 * Configures express cors() with origin allowlist from ConfigurationService.
 */

const cors = require('cors');

/**
 * Create CORS middleware.
 * @param {Object} config - ConfigurationService instance
 * @returns {Function} Express middleware
 */
function createCorsMiddleware(config) {
  const originsStr = config.get('CORS_ALLOWED_ORIGINS', '*');
  const origins = originsStr === '*' ? '*' : originsStr.split(',').map((o) => o.trim());

  return cors({
    origin: origins,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true,
  });
}

module.exports = createCorsMiddleware;
