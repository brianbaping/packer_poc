'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('../security-audit.service', () => ({
  AUDIT_EVENT_TYPES: {
    LOGIN_SUCCESS: 'LOGIN_SUCCESS',
    LOGIN_FAILURE: 'LOGIN_FAILURE',
    LOGOUT: 'LOGOUT',
    TOKEN_REFRESH: 'TOKEN_REFRESH',
  },
}));

describe('AuthService', () => {
  let AuthService;
  let bcrypt;
  let jwt;
  let service;
  let mockUserRepo, mockDb, mockRedis, mockAuditService, mockConfig;

  const testUser = {
    id: 'user-123',
    username: 'testuser',
    display_name: 'Test User',
    password_hash: '$2b$12$hashedpassword',
    roles: ['packer'],
    workstation_id: 'WS-01',
    is_active: true,
  };

  beforeEach(async () => {
    vi.resetModules();
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));
    vi.mock('../security-audit.service', () => ({
      AUDIT_EVENT_TYPES: {
        LOGIN_SUCCESS: 'LOGIN_SUCCESS',
        LOGIN_FAILURE: 'LOGIN_FAILURE',
        LOGOUT: 'LOGOUT',
        TOKEN_REFRESH: 'TOKEN_REFRESH',
      },
    }));

    bcrypt = require('bcrypt');
    jwt = require('jsonwebtoken');
    AuthService = require('../auth.service');

    mockUserRepo = {
      findByUsername: vi.fn().mockResolvedValue(testUser),
      findById: vi.fn().mockResolvedValue(testUser),
    };

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    mockRedis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    };

    mockAuditService = {
      log: vi.fn(),
    };

    mockConfig = {
      get: vi.fn((key, def) => {
        const vals = {
          JWT_SECRET: 'test-jwt-secret',
          JWT_REFRESH_SECRET: 'test-jwt-refresh-secret',
        };
        return vals[key] || def;
      }),
    };

    service = new AuthService({
      userRepo: mockUserRepo,
      db: mockDb,
      redis: mockRedis,
      auditService: mockAuditService,
      config: mockConfig,
    });
  });

  describe('login()', () => {
    it('returns accessToken and user on valid credentials', async () => {
      // Mock bcrypt.compare to return true
      vi.spyOn(bcrypt, 'compare').mockResolvedValue(true);
      vi.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-refresh-token');

      const result = await service.login({
        username: 'testuser',
        password: 'password123',
        workstationId: 'WS-01',
      });

      expect(result).not.toBeNull();
      expect(result.accessToken).toBeDefined();
      expect(result.user.id).toBe('user-123');
      expect(result.user.username).toBe('testuser');
      expect(result.user.roles).toEqual(['packer']);
    });

    it('returns null on wrong password', async () => {
      vi.spyOn(bcrypt, 'compare').mockResolvedValue(false);

      const result = await service.login({
        username: 'testuser',
        password: 'wrongpassword',
      });

      expect(result).toBeNull();
    });

    it('returns null when user not found', async () => {
      mockUserRepo.findByUsername.mockResolvedValue(null);

      const result = await service.login({
        username: 'nonexistent',
        password: 'password',
      });

      expect(result).toBeNull();
    });

    it('returns null for inactive user', async () => {
      mockUserRepo.findByUsername.mockResolvedValue({ ...testUser, is_active: false });

      const result = await service.login({
        username: 'testuser',
        password: 'password',
      });

      expect(result).toBeNull();
    });

    it('uses bcrypt.compare (not compareSync)', async () => {
      const compareSpy = vi.spyOn(bcrypt, 'compare').mockResolvedValue(true);
      vi.spyOn(bcrypt, 'hash').mockResolvedValue('hash');

      await service.login({ username: 'testuser', password: 'pass' });

      expect(compareSpy).toHaveBeenCalled();
    });

    it('logs LOGIN_SUCCESS audit event on success', async () => {
      vi.spyOn(bcrypt, 'compare').mockResolvedValue(true);
      vi.spyOn(bcrypt, 'hash').mockResolvedValue('hash');

      await service.login({
        username: 'testuser',
        password: 'pass',
        ipAddress: '127.0.0.1',
      });

      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'LOGIN_SUCCESS' })
      );
    });

    it('logs LOGIN_FAILURE audit event on wrong password', async () => {
      vi.spyOn(bcrypt, 'compare').mockResolvedValue(false);

      await service.login({
        username: 'testuser',
        password: 'wrong',
        ipAddress: '127.0.0.1',
      });

      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'LOGIN_FAILURE' })
      );
    });
  });

  describe('verifyAccessToken()', () => {
    it('returns decoded payload for valid token', async () => {
      const token = jwt.sign(
        { sub: 'user-123', username: 'testuser', roles: ['packer'], jti: 'jti-1' },
        'test-jwt-secret',
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      const decoded = await service.verifyAccessToken(token);
      expect(decoded.sub).toBe('user-123');
      expect(decoded.username).toBe('testuser');
    });

    it('throws on expired token', async () => {
      const token = jwt.sign(
        { sub: 'user-123', jti: 'jti-1' },
        'test-jwt-secret',
        { algorithm: 'HS256', expiresIn: '-1s' }
      );

      await expect(service.verifyAccessToken(token)).rejects.toThrow();
    });

    it('throws on denylisted JTI', async () => {
      mockRedis.get.mockResolvedValue('1');

      const token = jwt.sign(
        { sub: 'user-123', jti: 'revoked-jti' },
        'test-jwt-secret',
        { algorithm: 'HS256', expiresIn: '15m' }
      );

      await expect(service.verifyAccessToken(token)).rejects.toThrow('Token has been revoked');
    });
  });

  describe('logout()', () => {
    it('adds access token JTI to Redis denylist', async () => {
      vi.spyOn(bcrypt, 'compare').mockResolvedValue(true);

      const accessToken = jwt.sign(
        { sub: 'user-123', jti: 'test-jti' },
        'test-jwt-secret',
        { algorithm: 'HS256', expiresIn: '15m' }
      );
      const refreshToken = jwt.sign(
        { sub: 'user-123', type: 'refresh' },
        'test-jwt-refresh-secret',
        { expiresIn: 28800 }
      );

      await service.logout(refreshToken, accessToken);

      expect(mockRedis.set).toHaveBeenCalledWith(
        'denylist:test-jti',
        '1',
        expect.any(Number)
      );
    });
  });

  describe('refresh()', () => {
    it('returns new accessToken and rotates refresh token', async () => {
      const refreshToken = jwt.sign(
        { sub: 'user-123', username: 'testuser', type: 'refresh' },
        'test-jwt-refresh-secret',
        { expiresIn: 28800 }
      );

      const mockRow = {
        id: 'rt-1',
        user_id: 'user-123',
        token_hash: 'hashed',
        workstation_id: 'WS-01',
        expires_at: new Date(Date.now() + 3600000),
      };

      mockDb.query
        .mockResolvedValueOnce({ rows: [mockRow] }) // SELECT refresh_tokens
        .mockResolvedValueOnce({ rows: [] })       // DELETE old
        .mockResolvedValueOnce({ rows: [] });      // INSERT new

      vi.spyOn(bcrypt, 'compare').mockResolvedValue(true);
      vi.spyOn(bcrypt, 'hash').mockResolvedValue('new-hash');

      const result = await service.refresh(refreshToken);

      expect(result).not.toBeNull();
      expect(result.accessToken).toBeDefined();
      expect(result.refreshToken).toBeDefined();
    });

    it('returns null for invalid refresh token', async () => {
      const result = await service.refresh('invalid-token');
      expect(result).toBeNull();
    });
  });

  describe('hashPassword()', () => {
    it('returns a bcrypt hash', async () => {
      const hash = await AuthService.hashPassword('password123');
      expect(hash).toBeDefined();
      expect(hash.startsWith('$2b$')).toBe(true);
    });
  });
});
