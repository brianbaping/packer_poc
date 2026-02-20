'use strict';

/**
 * Error Report Route
 *
 * POST /report-issue - No auth required, rate limited
 */

const express = require('express');
const { z } = require('zod');
const { validateBody } = require('../middleware/validation.middleware');

const errorReportSchema = z.object({
  stationId: z.string().optional(),
  username: z.string().optional(),
  errorMessage: z.string().min(1),
  stackTrace: z.string().optional(),
  component: z.string().optional(),
  context: z.any().optional(),
});

/**
 * @param {Object} deps
 * @param {Object} deps.db - DatabaseService
 * @param {Object} [deps.notificationService]
 * @param {Function} [deps.errorReportingLimiter]
 * @returns {import('express').Router}
 */
function createErrorReportRoutes({ db, notificationService, errorReportingLimiter }) {
  const router = express.Router();

  const middleware = [];
  if (errorReportingLimiter) {
    middleware.push(errorReportingLimiter);
  }
  middleware.push(validateBody(errorReportSchema));

  router.post('/', ...middleware, async (req, res, next) => {
    try {
      const { stationId, username, errorMessage, stackTrace, component, context } = req.body;

      await db.query(
        `INSERT INTO packer.error_reports
          (station_id, username, error_message, stack_trace, component, context)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          stationId || null,
          username || null,
          errorMessage,
          stackTrace || null,
          component || null,
          context ? JSON.stringify(context) : null,
        ]
      );

      // Fire-and-forget notification
      if (notificationService) {
        const { notifyErrorReport } = require('../services/notification.service');
        notificationService
          .sendToTopic('error-reports', notifyErrorReport({ stationId, username, errorMessage }))
          .catch(() => {});
      }

      res.status(201).json({ message: 'Error report submitted' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createErrorReportRoutes;
