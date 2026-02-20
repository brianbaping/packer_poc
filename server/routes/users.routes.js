'use strict';

/**
 * User Management Routes
 *
 * GET    /api/users       - List users (admin/supervisor)
 * POST   /api/users       - Create user (admin)
 * PUT    /api/users/:userId - Update user (admin)
 * DELETE /api/users/:userId - Soft-delete user (admin)
 */

const express = require('express');
const { z } = require('zod');
const bcrypt = require('bcrypt');
const { validateBody } = require('../middleware/validation.middleware');
const { authorize } = require('../middleware/auth.middleware');
const { AUDIT_EVENT_TYPES } = require('../services/security-audit.service');

const BCRYPT_COST = 12;

const createUserSchema = z.object({
  username: z.string().min(2).max(100),
  password: z.string().min(6),
  displayName: z.string().min(1),
  workstationId: z.string().optional(),
  roles: z.array(z.enum(['packer', 'supervisor', 'admin'])).min(1),
});

const updateUserSchema = z.object({
  username: z.string().min(2).max(100).optional(),
  password: z.string().min(6).optional(),
  displayName: z.string().min(1).optional(),
  workstationId: z.string().optional(),
  roles: z
    .array(z.enum(['packer', 'supervisor', 'admin']))
    .min(1)
    .optional(),
  isActive: z.boolean().optional(),
});

/**
 * Create user management routes.
 * @param {Object} deps
 * @param {Object} deps.userRepo - UserRepository
 * @param {Object} deps.auditService - SecurityAuditService
 * @param {Function} deps.authenticate - authenticate middleware
 * @param {Function} [deps.userCreationLimiter] - rate limiter
 * @returns {import('express').Router}
 */
function createUserRoutes({ userRepo, auditService, authenticate, userCreationLimiter }) {
  const router = express.Router();

  // All routes require authentication
  router.use(authenticate);

  // GET /api/users - admin/supervisor
  router.get('/', authorize('admin', 'supervisor'), async (req, res, next) => {
    try {
      const { role, isActive } = req.query;
      const filters = {};
      if (role) {
        filters.role = role;
      }
      if (isActive !== undefined) {
        filters.isActive = isActive === 'true';
      }

      const users = await userRepo.findAll(filters);

      // Strip password_hash from response
      const sanitized = users.map(({ password_hash: _password_hash, ...rest }) => rest);
      res.json(sanitized);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/users - admin only
  const createMiddleware = [authorize('admin')];
  if (userCreationLimiter) {
    createMiddleware.push(userCreationLimiter);
  }
  createMiddleware.push(validateBody(createUserSchema));

  router.post('/', ...createMiddleware, async (req, res, next) => {
    try {
      const { username, password, displayName, workstationId, roles } = req.body;

      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

      const user = await userRepo.create({
        username,
        passwordHash,
        displayName,
        workstationId,
        roles,
      });

      auditService.log({
        eventType: AUDIT_EVENT_TYPES.USER_CREATED,
        userId: user.id,
        username: req.user.username,
        ipAddress: req.ip,
        details: { createdUser: username, roles },
      });

      const { password_hash: _password_hash, ...sanitized } = user;
      res.status(201).json(sanitized);
    } catch (err) {
      if (err.code === '23505') {
        // Unique constraint violation
        return res.status(409).json({ error: 'Conflict', message: 'Username already exists' });
      }
      next(err);
    }
  });

  // PUT /api/users/:userId - admin only
  router.put(
    '/:userId',
    authorize('admin'),
    validateBody(updateUserSchema),
    async (req, res, next) => {
      try {
        const { userId } = req.params;
        const updates = { ...req.body };

        if (updates.password) {
          updates.passwordHash = await bcrypt.hash(updates.password, BCRYPT_COST);
          delete updates.password;
        }

        const user = await userRepo.update(userId, updates);
        if (!user) {
          return res.status(404).json({ error: 'Not Found', message: 'User not found' });
        }

        auditService.log({
          eventType: AUDIT_EVENT_TYPES.USER_UPDATED,
          userId,
          username: req.user.username,
          ipAddress: req.ip,
          details: { updatedFields: Object.keys(req.body) },
        });

        const { password_hash: _password_hash, ...sanitized } = user;
        res.json(sanitized);
      } catch (err) {
        next(err);
      }
    }
  );

  // DELETE /api/users/:userId - admin only
  router.delete('/:userId', authorize('admin'), async (req, res, next) => {
    try {
      const { userId } = req.params;
      const user = await userRepo.softDelete(userId);
      if (!user) {
        return res.status(404).json({ error: 'Not Found', message: 'User not found' });
      }

      auditService.log({
        eventType: AUDIT_EVENT_TYPES.USER_DELETED,
        userId,
        username: req.user.username,
        ipAddress: req.ip,
      });

      res.json({ message: 'User deactivated', userId });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createUserRoutes;
