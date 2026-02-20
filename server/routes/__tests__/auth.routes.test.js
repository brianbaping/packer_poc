'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const createAuthRoutes = require('../auth.routes');

describe('Authentication Routes', () => {
  let app;
  let mockAuthService, mockAuditService;

  beforeEach(() => {
    mockAuthService = {
      login: vi.fn(),
      refresh: vi.fn(),
      logout: vi.fn(),
    };

    mockAuditService = { log: vi.fn() };

    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/auth',
      createAuthRoutes({
        authService: mockAuthService,
        auditService: mockAuditService,
      })
    );
  });

  describe('POST /auth/login', () => {
    it('returns accessToken and user on valid credentials and sets cookie', async () => {
      mockAuthService.login.mockResolvedValue({
        accessToken: 'access-123',
        refreshToken: 'refresh-456',
        user: { id: '1', username: 'alice', roles: ['packer'] },
      });

      const res = await request(app)
        .post('/auth/login')
        .send({ username: 'alice', password: 'password123' });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBe('access-123');
      expect(res.body.user.username).toBe('alice');
      // Check Set-Cookie header
      expect(res.headers['set-cookie']).toBeDefined();
      expect(res.headers['set-cookie'][0]).toContain('refreshToken');
    });

    it('returns 401 on wrong password', async () => {
      mockAuthService.login.mockResolvedValue(null);

      const res = await request(app)
        .post('/auth/login')
        .send({ username: 'alice', password: 'wrongpassword' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid credentials');
    });

    it('returns 400 with missing username', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({ password: 'abc123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation Error');
    });
  });

  describe('POST /auth/refresh', () => {
    it('returns new accessToken with valid cookie', async () => {
      mockAuthService.refresh.mockResolvedValue({
        accessToken: 'new-access-123',
        refreshToken: 'new-refresh-456',
      });

      const res = await request(app)
        .post('/auth/refresh')
        .set('Cookie', 'refreshToken=old-refresh-token');

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBe('new-access-123');
    });

    it('returns 401 without cookie', async () => {
      const res = await request(app).post('/auth/refresh');
      expect(res.status).toBe(401);
    });

    it('returns 401 for invalid refresh token', async () => {
      mockAuthService.refresh.mockResolvedValue(null);

      const res = await request(app)
        .post('/auth/refresh')
        .set('Cookie', 'refreshToken=invalid-token');

      expect(res.status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('clears refreshToken cookie', async () => {
      mockAuthService.logout.mockResolvedValue(undefined);

      const res = await request(app)
        .post('/auth/logout')
        .set('Cookie', 'refreshToken=some-token')
        .set('Authorization', 'Bearer some-access-token');

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logged out');
      // Cookie should be cleared
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      // The cookie should have an expiry in the past (cleared)
      expect(cookies[0]).toContain('refreshToken=');
    });
  });
});
