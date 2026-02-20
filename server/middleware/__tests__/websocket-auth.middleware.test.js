'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

vi.mock('../../services/security-audit.service', () => ({
  AUDIT_EVENT_TYPES: {
    WEBSOCKET_AUTH: 'WEBSOCKET_AUTH',
    WEBSOCKET_AUTH_FAILED: 'WEBSOCKET_AUTH_FAILED',
  },
}));

describe('WebSocket Auth Middleware', () => {
  let createWebSocketAuthMiddleware, createEventAuthMiddleware;
  let mockAuthService, mockAuditService;
  let mockSocket, mockNext;

  beforeEach(() => {
    vi.resetModules();
    vi.mock('../../services/security-audit.service', () => ({
      AUDIT_EVENT_TYPES: {
        WEBSOCKET_AUTH: 'WEBSOCKET_AUTH',
        WEBSOCKET_AUTH_FAILED: 'WEBSOCKET_AUTH_FAILED',
      },
    }));

    ({ createWebSocketAuthMiddleware, createEventAuthMiddleware } = require('../websocket-auth.middleware'));

    mockAuthService = {
      verifyAccessToken: vi.fn(),
    };

    mockAuditService = {
      log: vi.fn(),
    };

    mockSocket = {
      handshake: {
        auth: {},
        address: '127.0.0.1',
      },
      user: null,
    };

    mockNext = vi.fn();
  });

  describe('createWebSocketAuthMiddleware', () => {
    it('calls next(Error) when token is missing', async () => {
      const middleware = createWebSocketAuthMiddleware(mockAuthService, mockAuditService);
      await middleware(mockSocket, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
      expect(mockNext.mock.calls[0][0].message).toBe('Authentication failed');
    });

    it('attaches decoded user to socket.user on valid JWT', async () => {
      mockSocket.handshake.auth.token = 'valid-token';
      mockAuthService.verifyAccessToken.mockResolvedValue({
        sub: 'user-123',
        username: 'testuser',
        roles: ['packer'],
        workstationId: 'WS-01',
      });

      const middleware = createWebSocketAuthMiddleware(mockAuthService, mockAuditService);
      await middleware(mockSocket, mockNext);

      expect(mockSocket.user).toEqual({
        id: 'user-123',
        username: 'testuser',
        roles: ['packer'],
        workstationId: 'WS-01',
      });
      expect(mockNext).toHaveBeenCalledWith();
    });

    it('calls next(Error) on expired JWT', async () => {
      mockSocket.handshake.auth.token = 'expired-token';
      mockAuthService.verifyAccessToken.mockRejectedValue(new Error('jwt expired'));

      const middleware = createWebSocketAuthMiddleware(mockAuthService, mockAuditService);
      await middleware(mockSocket, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    });

    it('logs WEBSOCKET_AUTH_FAILED audit event on rejection', async () => {
      mockSocket.handshake.auth.token = 'bad-token';
      mockAuthService.verifyAccessToken.mockRejectedValue(new Error('invalid'));

      const middleware = createWebSocketAuthMiddleware(mockAuthService, mockAuditService);
      await middleware(mockSocket, mockNext);

      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'WEBSOCKET_AUTH_FAILED' })
      );
    });

    it('logs WEBSOCKET_AUTH audit event on success', async () => {
      mockSocket.handshake.auth.token = 'valid-token';
      mockAuthService.verifyAccessToken.mockResolvedValue({
        sub: 'user-123',
        username: 'testuser',
        roles: ['packer'],
      });

      const middleware = createWebSocketAuthMiddleware(mockAuthService, mockAuditService);
      await middleware(mockSocket, mockNext);

      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'WEBSOCKET_AUTH' })
      );
    });
  });

  describe('createEventAuthMiddleware', () => {
    it('returns false when user has role "packer" but requires "supervisor"', () => {
      const check = createEventAuthMiddleware('supervisor');
      const socket = { user: { roles: ['packer'] } };
      const callback = vi.fn();

      const result = check(socket, {}, callback);

      expect(result).toBe(false);
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
    });

    it('returns true when user has required role', () => {
      const check = createEventAuthMiddleware('supervisor', 'admin');
      const socket = { user: { roles: ['admin'] } };
      const callback = vi.fn();

      const result = check(socket, {}, callback);

      expect(result).toBe(true);
    });

    it('returns false when no user on socket', () => {
      const check = createEventAuthMiddleware('supervisor');
      const socket = {};
      const callback = vi.fn();

      const result = check(socket, {}, callback);

      expect(result).toBe(false);
    });
  });
});
