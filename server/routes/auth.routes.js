'use strict';

/**
 * Authentication Routes
 *
 * POST /auth/login   - Login
 * POST /auth/refresh - Refresh token
 * POST /auth/logout  - Logout
 *
 * These are at /auth/* prefix (not /api/*) so general API auth middleware
 * does not apply.
 */

const express = require('express');
const { z } = require('zod');
const { validateBody } = require('../middleware/validation.middleware');

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  workstationId: z.string().optional(),
});

const REFRESH_COOKIE_NAME = 'refreshToken';
const REFRESH_COOKIE_MAX_AGE = 8 * 60 * 60 * 1000; // 8 hours

/**
 * Create auth routes.
 * @param {Object} deps
 * @param {Object} deps.authService
 * @param {Object} deps.auditService
 * @param {Function} [deps.authLimiter]
 * @param {Function} [deps.tokenRefreshLimiter]
 * @returns {import('express').Router}
 */
function createAuthRoutes({ authService, _auditService, authLimiter, tokenRefreshLimiter }) {
  const router = express.Router();

  // POST /auth/login
  const loginMiddleware = [];
  if (authLimiter) {
    loginMiddleware.push(authLimiter);
  }
  loginMiddleware.push(validateBody(loginSchema));

  router.post('/login', ...loginMiddleware, async (req, res, next) => {
    try {
      const { username, password, workstationId } = req.body;

      const result = await authService.login({
        username,
        password,
        workstationId,
        ipAddress: req.ip,
      });

      if (!result) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Set refresh token as HttpOnly cookie
      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: REFRESH_COOKIE_MAX_AGE,
        path: '/auth',
      });

      res.json({
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/refresh
  const refreshMiddleware = [];
  if (tokenRefreshLimiter) {
    refreshMiddleware.push(tokenRefreshLimiter);
  }

  router.post('/refresh', ...refreshMiddleware, async (req, res, next) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (!refreshToken) {
        return res.status(401).json({ error: 'No refresh token' });
      }

      const result = await authService.refresh(refreshToken);
      if (!result) {
        return res.status(401).json({ error: 'Invalid or expired refresh token' });
      }

      // Set new refresh token cookie
      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: REFRESH_COOKIE_MAX_AGE,
        path: '/auth',
      });

      res.json({ accessToken: result.accessToken });
    } catch (err) {
      next(err);
    }
  });

  // POST /auth/logout
  router.post('/logout', async (req, res, next) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const authHeader = req.headers.authorization;
      const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

      await authService.logout(refreshToken, accessToken);

      // Clear cookie
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
      res.json({ message: 'Logged out' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createAuthRoutes;
