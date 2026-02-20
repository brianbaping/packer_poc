'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createHealthRoutes = require('../health.routes');

describe('Health Routes', () => {
  let app;
  let mockHealthService;

  beforeEach(() => {
    mockHealthService = {
      getStatus: vi.fn(),
      checkDatabase: vi.fn(),
      checkRedis: vi.fn(),
    };

    app = express();
    app.use('/health', createHealthRoutes(mockHealthService));
  });

  describe('GET /health/live', () => {
    it('returns 200 even when database is down', async () => {
      // /health/live never checks DB
      const res = await request(app).get('/health/live');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  describe('GET /health/ready', () => {
    it('returns 503 when database is unhealthy', async () => {
      mockHealthService.getStatus.mockResolvedValue({
        healthy: false,
        uptime: 100,
        checks: {
          database: { healthy: false, latencyMs: 0 },
          redis: { healthy: true, latencyMs: 5 },
          serviceAccounts: { configured: true },
        },
      });

      const res = await request(app).get('/health/ready');
      expect(res.status).toBe(503);
      expect(res.body.status).toBe('not ready');
    });

    it('returns 200 when all checks pass', async () => {
      mockHealthService.getStatus.mockResolvedValue({
        healthy: true,
        uptime: 100,
        checks: {
          database: { healthy: true, latencyMs: 5 },
          redis: { healthy: true, latencyMs: 3 },
          serviceAccounts: { configured: true },
        },
      });

      const res = await request(app).get('/health/ready');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  describe('GET /health', () => {
    it('returns status ok with uptime when all checks pass', async () => {
      mockHealthService.getStatus.mockResolvedValue({
        healthy: true,
        uptime: 3600,
        checks: {
          database: { healthy: true, latencyMs: 2 },
          redis: { healthy: true, latencyMs: 1 },
          serviceAccounts: { configured: true },
        },
      });

      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.uptime).toBe(3600);
      expect(res.body.timestamp).toBeDefined();
    });

    it('returns 503 with degraded status when checks fail', async () => {
      mockHealthService.getStatus.mockResolvedValue({
        healthy: false,
        uptime: 100,
        checks: {
          database: { healthy: false, latencyMs: 0 },
          redis: { healthy: true, latencyMs: 1 },
          serviceAccounts: { configured: false },
        },
      });

      const res = await request(app).get('/health');
      expect(res.status).toBe(503);
      expect(res.body.status).toBe('degraded');
    });
  });

  it('health routes respond without JWT token', async () => {
    mockHealthService.getStatus.mockResolvedValue({
      healthy: true,
      uptime: 10,
      checks: {},
    });

    // No Authorization header
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });
});
