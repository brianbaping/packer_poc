'use strict';

/**
 * WebSocket Authentication Middleware
 *
 * Socket.IO connection handshake JWT auth.
 * createEventAuthMiddleware for role checks on specific events.
 */

const { AUDIT_EVENT_TYPES } = require('../services/security-audit.service');

/**
 * Create the Socket.IO connection handshake middleware.
 * @param {Object} authService - AuthService instance
 * @param {Object} auditService - SecurityAuditService instance
 * @returns {Function} Socket.IO middleware (socket, next)
 */
function createWebSocketAuthMiddleware(authService, auditService) {
  return async function websocketAuth(socket, next) {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) {
        auditService.log({
          eventType: AUDIT_EVENT_TYPES.WEBSOCKET_AUTH_FAILED,
          ipAddress: socket.handshake.address,
          details: { reason: 'Missing token' },
        });
        return next(new Error('Authentication failed'));
      }

      const decoded = await authService.verifyAccessToken(token);

      socket.user = {
        id: decoded.sub,
        username: decoded.username,
        roles: decoded.roles || [],
        workstationId: decoded.workstationId,
      };

      auditService.log({
        eventType: AUDIT_EVENT_TYPES.WEBSOCKET_AUTH,
        userId: decoded.sub,
        username: decoded.username,
        ipAddress: socket.handshake.address,
      });

      next();
    } catch (err) {
      auditService.log({
        eventType: AUDIT_EVENT_TYPES.WEBSOCKET_AUTH_FAILED,
        ipAddress: socket.handshake.address,
        details: { reason: err.message },
      });
      return next(new Error('Authentication failed'));
    }
  };
}

/**
 * Create event-level authorization middleware factory.
 * Checks socket.user.roles for required roles before executing an event handler.
 *
 * @param {...string} requiredRoles
 * @returns {Function} (socket, data, callback) => checks roles
 */
function createEventAuthMiddleware(...requiredRoles) {
  return function eventAuthCheck(socket, _data, callback) {
    if (!socket.user) {
      const error = new Error('Authentication required');
      if (typeof callback === 'function') {
        callback({ error: error.message });
      }
      return false;
    }

    const userRoles = socket.user.roles || [];
    const hasRole = requiredRoles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      const error = new Error(`Requires one of roles: ${requiredRoles.join(', ')}`);
      if (typeof callback === 'function') {
        callback({ error: error.message });
      }
      return false;
    }

    return true;
  };
}

module.exports = { createWebSocketAuthMiddleware, createEventAuthMiddleware };
