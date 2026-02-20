'use strict';

/**
 * Request Logger Middleware
 *
 * pino-http with correlation IDs (UUID v4) per request.
 */

const pinoHttp = require('pino-http');
const { v4: uuidv4 } = require('uuid');
const { logger } = require('../observability/logger');

/**
 * Create request logger middleware.
 * @returns {Function} Express middleware
 */
function createRequestLogger() {
  return pinoHttp({
    logger,
    genReqId: (req) => {
      const id = req.headers['x-correlation-id'] || uuidv4();
      req.correlationId = id;
      return id;
    },
    customSuccessMessage: (req, res) => {
      return `${req.method} ${req.url} ${res.statusCode}`;
    },
    customErrorMessage: (req, res, err) => {
      return `${req.method} ${req.url} ${res.statusCode} - ${err.message}`;
    },
    customProps: (req) => ({
      correlationId: req.correlationId || req.id,
    }),
    // Attach X-Correlation-ID to response
    customAttributeKeys: {
      reqId: 'correlationId',
    },
  });
}

/**
 * Simple correlation ID middleware (for use without pino-http).
 * @returns {Function} Express middleware
 */
function correlationIdMiddleware() {
  return (req, res, next) => {
    const id = req.headers['x-correlation-id'] || uuidv4();
    req.correlationId = id;
    res.setHeader('X-Correlation-ID', id);
    next();
  };
}

module.exports = { createRequestLogger, correlationIdMiddleware };
