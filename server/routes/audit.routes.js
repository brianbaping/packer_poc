'use strict';

/**
 * Audit Log Routes
 *
 * GET /api/audit-logs - admin only
 */

const express = require('express');
const { z } = require('zod');
const { authorize } = require('../middleware/auth.middleware');
const { validateQuery } = require('../middleware/validation.middleware');

const auditQuerySchema = z.object({
  eventType: z.string().optional(),
  userId: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  limit: z.coerce.number().min(1).max(500).default(50),
  offset: z.coerce.number().min(0).default(0),
});

/**
 * @param {Object} deps
 * @param {Object} deps.auditService - SecurityAuditService
 * @param {Function} deps.authenticate
 * @returns {import('express').Router}
 */
function createAuditRoutes({ auditService, authenticate }) {
  const router = express.Router();

  router.use(authenticate);
  router.use(authorize('admin'));

  router.get('/', validateQuery(auditQuerySchema), async (req, res, next) => {
    try {
      const result = await auditService.getAuditLogs(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createAuditRoutes;
