'use strict';

/**
 * Error Handler Middleware
 *
 * Global Express error handler.
 * Converts known error types to structured JSON responses.
 * Never leaks stack traces in production.
 */

const { ZodError } = require('zod');
const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'error-handler' });

/**
 * Custom error classes for structured handling.
 */
class AuthError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'AuthError';
    this.statusCode = 401;
  }
}

class ForbiddenError extends Error {
  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
    this.statusCode = 403;
  }
}

class NotFoundError extends Error {
  constructor(message = 'Not Found') {
    super(message);
    this.name = 'NotFoundError';
    this.statusCode = 404;
  }
}

/**
 * Global error handling middleware.
 * Must have 4 arguments (err, req, res, next) for Express to recognize it.
 */
function errorHandler(err, req, res, _next) {
  // Zod validation errors
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation Error',
      details: err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  // Custom typed errors
  if (err.statusCode) {
    const response = {
      error: err.name || 'Error',
      message: err.message,
    };
    return res.status(err.statusCode).json(response);
  }

  // Unknown / unexpected errors
  log.error({ err: err.message, stack: err.stack, url: req.url }, 'Unhandled error');

  const isProduction = process.env.NODE_ENV === 'production';
  return res.status(500).json({
    error: 'Internal Server Error',
    message: isProduction ? 'An unexpected error occurred' : err.message,
  });
}

module.exports = { errorHandler, AuthError, ForbiddenError, NotFoundError };
