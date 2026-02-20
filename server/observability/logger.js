'use strict';

/**
 * Structured Logger (pino)
 *
 * Provides the application-wide pino logger instance.
 * Usage:
 *   const { logger, createChildLogger } = require('./observability/logger');
 *   const log = createChildLogger({ module: 'auth' });
 *   log.info('User logged in');
 */

const pino = require('pino');

/**
 * Create the root logger.
 * LOG_LEVEL may be set before this module is first required;
 * it can also be overridden later via logger.level = 'debug'.
 */
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: { service: 'is-packer' },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level(label) {
      return { level: label };
    },
  },
});

/**
 * Create a child logger with additional context bindings.
 * @param {Object} bindings - key/value pairs to include in every log line
 * @returns {import('pino').Logger}
 */
function createChildLogger(bindings) {
  return logger.child(bindings);
}

module.exports = { logger, createChildLogger };
