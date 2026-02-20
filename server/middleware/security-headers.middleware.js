'use strict';

/**
 * Security Headers Middleware
 *
 * Helmet.js with CSP, HSTS, X-Frame-Options, X-Content-Type-Options.
 */

const helmet = require('helmet');

/**
 * Create security headers middleware.
 * @returns {Function} Express middleware
 */
function createSecurityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'wss:', 'ws:'],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        mediaSrc: ["'none'"],
        frameSrc: ["'none'"],
      },
    },
    hsts: {
      maxAge: 365 * 24 * 60 * 60, // 1 year
      includeSubDomains: true,
      preload: true,
    },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
}

module.exports = createSecurityHeaders;
