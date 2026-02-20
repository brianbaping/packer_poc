'use strict';

/**
 * Logging Routes
 *
 * POST /api/logs/api      - Log API call
 * GET  /api/logs/api      - Query API logs (supervisor/admin)
 * POST /api/logs/activity  - Log activity
 * GET  /api/logs/activity  - Query activity logs (supervisor/admin)
 */

const express = require('express');
const { z } = require('zod');
const { validateBody, validateQuery } = require('../middleware/validation.middleware');
const { authorize } = require('../middleware/auth.middleware');

const apiLogSchema = z.object({
  stationId: z.string().optional(),
  username: z.string().optional(),
  endpoint: z.string(),
  method: z.string(),
  statusCode: z.number(),
  durationMs: z.number(),
  requestPayload: z.any().optional(),
  responsePayload: z.any().optional(),
  error: z.string().optional(),
});

const activityLogSchema = z.object({
  userId: z.string().optional(),
  action: z.string().min(1),
  data: z.any().optional(),
  sessionId: z.string().optional(),
});

const logQuerySchema = z.object({
  stationId: z.string().optional(),
  userId: z.string().optional(),
  sessionId: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().min(1).max(500).default(50),
});

/**
 * @param {Object} deps
 * @param {Object} deps.activityRepo
 * @param {Function} deps.authenticate
 * @returns {import('express').Router}
 */
function createLogsRoutes({ activityRepo, authenticate }) {
  const router = express.Router();
  router.use(authenticate);

  // POST /api/logs/api
  router.post('/api', validateBody(apiLogSchema), async (req, res, next) => {
    try {
      await activityRepo.createApiLog(req.body);
      res.status(201).json({ message: 'API log created' });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/logs/api - supervisor/admin only
  router.get(
    '/api',
    authorize('supervisor', 'admin'),
    validateQuery(logQuerySchema),
    async (req, res, next) => {
      try {
        const result = await activityRepo.getApiLogs(req.query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // POST /api/logs/activity
  router.post('/activity', validateBody(activityLogSchema), async (req, res, next) => {
    try {
      await activityRepo.createActivityLog(req.body);
      res.status(201).json({ message: 'Activity log created' });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/logs/activity - supervisor/admin only
  router.get(
    '/activity',
    authorize('supervisor', 'admin'),
    validateQuery(logQuerySchema),
    async (req, res, next) => {
      try {
        const result = await activityRepo.getActivityLogs(req.query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createLogsRoutes;
