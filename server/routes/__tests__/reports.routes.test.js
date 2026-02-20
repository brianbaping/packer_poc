'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createReportsRoutes = require('../reports.routes');

describe('Reports Routes', () => {
  let app;
  let mockSessionRepo, mockUserRepo;

  function makeAuth(roles) {
    return (req, _res, next) => {
      req.user = { id: '1', username: 'supervisor', roles };
      next();
    };
  }

  beforeEach(() => {
    mockSessionRepo = {
      findByDateRange: vi.fn().mockResolvedValue([
        {
          packer_name: 'Alice',
          packer_username: 'alice',
          items_packed: 100,
          boxes_packed: 10,
          active_minutes: 60,
          maintenance_minutes: 5,
          out_of_work_minutes: 5,
        },
        {
          packer_name: 'Alice',
          packer_username: 'alice',
          items_packed: 50,
          boxes_packed: 5,
          active_minutes: 30,
          maintenance_minutes: 2,
          out_of_work_minutes: 3,
        },
      ]),
    };

    mockUserRepo = {
      findByRole: vi.fn().mockResolvedValue([
        { id: '1', username: 'alice', display_name: 'Alice', roles: ['packer'] },
      ]),
    };
  });

  function buildApp(roles = ['supervisor']) {
    app = express();
    app.use(express.json());
    app.use(
      '/api/reports',
      createReportsRoutes({
        sessionRepo: mockSessionRepo,
        userRepo: mockUserRepo,
        authenticate: makeAuth(roles),
      })
    );
    return app;
  }

  describe('GET /api/reports/daily-summary', () => {
    it('returns array of packer summaries', async () => {
      buildApp();
      const res = await request(app).get('/api/reports/daily-summary?date=2026-01-15');

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body[0].packerName).toBe('Alice');
      expect(res.body[0].sessionsCount).toBe(2);
      expect(res.body[0].totalItemsPacked).toBe(150);
    });

    it('correctly calculates avgItemsPerMinute', async () => {
      buildApp();
      const res = await request(app).get('/api/reports/daily-summary?date=2026-01-15');

      // 150 items / 90 active minutes = 1.67
      expect(res.body[0].avgItemsPerMinute).toBeCloseTo(1.67, 1);
    });

    it('returns 400 when date param is missing', async () => {
      buildApp();
      const res = await request(app).get('/api/reports/daily-summary');
      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/reports/packers', () => {
    it('returns packer list', async () => {
      buildApp();
      const res = await request(app).get('/api/reports/packers');
      expect(res.status).toBe(200);
      expect(res.body[0].username).toBe('alice');
    });
  });

  it('packer-role user returns 403', async () => {
    buildApp(['packer']);
    const res = await request(app).get('/api/reports/daily-summary?date=2026-01-15');
    expect(res.status).toBe(403);
  });
});
