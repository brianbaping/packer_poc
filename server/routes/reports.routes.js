'use strict';

/**
 * Reports Routes
 *
 * GET /api/reports/daily-summary
 * GET /api/reports/packer-history
 * GET /api/reports/packers
 * GET /api/reports/date-range-summary
 *
 * All routes supervisor/admin only.
 */

const express = require('express');
const { z } = require('zod');
const { authorize } = require('../middleware/auth.middleware');
const { validateQuery } = require('../middleware/validation.middleware');

const dailySummarySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD format'),
});

const packerHistorySchema = z.object({
  username: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const dateRangeSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * Create reports routes.
 * @param {Object} deps
 * @param {Object} deps.sessionRepo
 * @param {Object} deps.userRepo
 * @param {Function} deps.authenticate
 * @returns {import('express').Router}
 */
function createReportsRoutes({ sessionRepo, userRepo, authenticate }) {
  const router = express.Router();

  router.use(authenticate);
  router.use(authorize('supervisor', 'admin'));

  // GET /api/reports/daily-summary?date=YYYY-MM-DD
  router.get('/daily-summary', validateQuery(dailySummarySchema), async (req, res, next) => {
    try {
      const { date } = req.query;
      const startDate = `${date}T00:00:00Z`;
      const endDate = `${date}T23:59:59Z`;

      const sessions = await sessionRepo.findByDateRange(startDate, endDate);

      // Aggregate per packer
      const packerMap = {};
      for (const session of sessions) {
        const name = session.packer_name || session.packer_username;
        if (!packerMap[name]) {
          packerMap[name] = {
            packerName: name,
            sessionsCount: 0,
            totalItemsPacked: 0,
            totalBoxesPacked: 0,
            totalActiveMinutes: 0,
            totalMaintenanceMinutes: 0,
            totalOutOfWorkMinutes: 0,
          };
        }
        const p = packerMap[name];
        p.sessionsCount++;
        p.totalItemsPacked += Number(session.items_packed) || 0;
        p.totalBoxesPacked += Number(session.boxes_packed) || 0;
        p.totalActiveMinutes += Number(session.active_minutes) || 0;
        p.totalMaintenanceMinutes += Number(session.maintenance_minutes) || 0;
        p.totalOutOfWorkMinutes += Number(session.out_of_work_minutes) || 0;
      }

      const summaries = Object.values(packerMap).map((p) => ({
        ...p,
        avgItemsPerMinute:
          p.totalActiveMinutes > 0
            ? Math.round((p.totalItemsPacked / p.totalActiveMinutes) * 100) / 100
            : 0,
      }));

      res.json(summaries);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/reports/packer-history
  router.get('/packer-history', validateQuery(packerHistorySchema), async (req, res, next) => {
    try {
      const { username, startDate, endDate } = req.query;
      const sessions = await sessionRepo.findByDateRange(
        `${startDate}T00:00:00Z`,
        `${endDate}T23:59:59Z`,
        { packerUsername: username }
      );

      res.json(sessions);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/reports/packers
  router.get('/packers', async (_req, res, next) => {
    try {
      const packers = await userRepo.findByRole('packer');
      const sanitized = packers.map(({ password_hash: _password_hash, ...rest }) => rest);
      res.json(sanitized);
    } catch (err) {
      next(err);
    }
  });

  // GET /api/reports/date-range-summary
  router.get('/date-range-summary', validateQuery(dateRangeSchema), async (req, res, next) => {
    try {
      const { startDate, endDate } = req.query;
      const sessions = await sessionRepo.findByDateRange(
        `${startDate}T00:00:00Z`,
        `${endDate}T23:59:59Z`
      );

      const summary = {
        totalSessions: sessions.length,
        totalItemsPacked: 0,
        totalBoxesPacked: 0,
        totalActiveMinutes: 0,
        totalMaintenanceMinutes: 0,
        totalOutOfWorkMinutes: 0,
      };

      for (const s of sessions) {
        summary.totalItemsPacked += Number(s.items_packed) || 0;
        summary.totalBoxesPacked += Number(s.boxes_packed) || 0;
        summary.totalActiveMinutes += Number(s.active_minutes) || 0;
        summary.totalMaintenanceMinutes += Number(s.maintenance_minutes) || 0;
        summary.totalOutOfWorkMinutes += Number(s.out_of_work_minutes) || 0;
      }

      summary.avgItemsPerMinute =
        summary.totalActiveMinutes > 0
          ? Math.round((summary.totalItemsPacked / summary.totalActiveMinutes) * 100) / 100
          : 0;

      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createReportsRoutes;
