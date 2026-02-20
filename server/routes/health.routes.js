'use strict';

/**
 * Health Check Routes
 *
 * GET /health       - Overall status
 * GET /health/live  - Liveness (always 200)
 * GET /health/ready - Readiness (503 if deps unhealthy)
 *
 * No authentication required.
 */

const express = require('express');

/**
 * Create health routes.
 * @param {Object} healthService - HealthService instance
 * @returns {import('express').Router}
 */
function createHealthRoutes(healthService) {
  const router = express.Router();

  // GET /health - overall status
  router.get('/', async (_req, res) => {
    try {
      const status = await healthService.getStatus();
      const httpStatus = status.healthy ? 200 : 503;
      res.status(httpStatus).json({
        status: status.healthy ? 'ok' : 'degraded',
        uptime: status.uptime,
        timestamp: new Date().toISOString(),
        checks: status.checks,
      });
    } catch (err) {
      res.status(503).json({
        status: 'error',
        message: err.message,
      });
    }
  });

  // GET /health/live - liveness (never blocks on DB)
  router.get('/live', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // GET /health/ready - readiness
  router.get('/ready', async (_req, res) => {
    try {
      const status = await healthService.getStatus();
      if (status.healthy) {
        res.status(200).json({
          status: 'ok',
          checks: status.checks,
        });
      } else {
        res.status(503).json({
          status: 'not ready',
          checks: status.checks,
        });
      }
    } catch (err) {
      res.status(503).json({
        status: 'error',
        message: err.message,
      });
    }
  });

  return router;
}

module.exports = createHealthRoutes;
