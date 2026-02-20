'use strict';

/**
 * Authentication and Authorization Middleware
 *
 * authenticate() — verifies JWT Bearer token, attaches req.user
 * authorize(...roles) — checks req.user.roles includes required roles
 */

/**
 * Create the authenticate middleware.
 * @param {Object} authService - AuthService instance
 * @returns {Function} Express middleware
 */
function createAuthenticate(authService) {
  return async function authenticate(req, res, next) {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res
          .status(401)
          .json({ error: 'Unauthorized', message: 'Missing or invalid Authorization header' });
      }

      const token = authHeader.slice(7);
      const decoded = await authService.verifyAccessToken(token);

      req.user = {
        id: decoded.sub,
        username: decoded.username,
        roles: decoded.roles || [],
        workstationId: decoded.workstationId,
      };

      next();
    } catch (err) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token' });
    }
  };
}

/**
 * Create the authorize middleware factory.
 * @param  {...string} requiredRoles - Roles allowed to access the route
 * @returns {Function} Express middleware
 */
function authorize(...requiredRoles) {
  return function authorizeMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Authentication required' });
    }

    const userRoles = req.user.roles || [];
    const hasRole = requiredRoles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      return res.status(403).json({
        error: 'Forbidden',
        message: `Requires one of roles: ${requiredRoles.join(', ')}`,
      });
    }

    next();
  };
}

module.exports = { createAuthenticate, authorize };
