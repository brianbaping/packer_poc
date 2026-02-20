'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { createAuthenticate, authorize } = require('../auth.middleware');

describe('Auth Middleware', () => {
  let mockAuthService;
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(() => {
    mockAuthService = {
      verifyAccessToken: vi.fn(),
    };

    mockReq = {
      headers: {},
    };

    mockRes = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };

    mockNext = vi.fn();
  });

  describe('authenticate()', () => {
    it('returns 401 with error JSON on missing Authorization header', async () => {
      const authenticate = createAuthenticate(mockAuthService);
      await authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Unauthorized' })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('returns 401 on malformed Authorization header (no Bearer)', async () => {
      mockReq.headers.authorization = 'Basic abc123';
      const authenticate = createAuthenticate(mockAuthService);
      await authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
    });

    it('returns 401 on invalid/expired token', async () => {
      mockReq.headers.authorization = 'Bearer invalid-token';
      mockAuthService.verifyAccessToken.mockRejectedValue(new Error('jwt expired'));

      const authenticate = createAuthenticate(mockAuthService);
      await authenticate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Unauthorized', message: 'Invalid or expired token' })
      );
    });

    it('attaches user to req and calls next() on valid token', async () => {
      mockReq.headers.authorization = 'Bearer valid-token';
      mockAuthService.verifyAccessToken.mockResolvedValue({
        sub: 'user-123',
        username: 'testuser',
        roles: ['packer'],
        workstationId: 'WS-01',
      });

      const authenticate = createAuthenticate(mockAuthService);
      await authenticate(mockReq, mockRes, mockNext);

      expect(mockReq.user).toEqual({
        id: 'user-123',
        username: 'testuser',
        roles: ['packer'],
        workstationId: 'WS-01',
      });
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('authorize()', () => {
    it('returns 401 when req.user is missing', () => {
      const middleware = authorize('admin');
      middleware(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(401);
    });

    it('returns 403 when user roles do not match required roles', () => {
      mockReq.user = { id: '1', username: 'test', roles: ['packer'] };
      const middleware = authorize('supervisor');
      middleware(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Forbidden' })
      );
    });

    it('calls next() when user has one of the required roles', () => {
      mockReq.user = { id: '1', username: 'test', roles: ['supervisor', 'packer'] };
      const middleware = authorize('supervisor', 'admin');
      middleware(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });

    it('authorize("supervisor") returns 403 when user has only ["packer"]', () => {
      mockReq.user = { id: '1', username: 'test', roles: ['packer'] };
      const middleware = authorize('supervisor');
      middleware(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(403);
    });

    it('authorize("admin") allows user with admin role', () => {
      mockReq.user = { id: '1', username: 'test', roles: ['admin'] };
      const middleware = authorize('admin');
      middleware(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });
  });
});
