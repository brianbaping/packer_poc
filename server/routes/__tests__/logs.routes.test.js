'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createLogsRoutes = require('../logs.routes');

describe('Logs Routes', () => {
  let app;
  let mockActivityRepo;

  function makeAuth(roles = ['supervisor']) {
    return (req, _res, next) => {
      req.user = { id: '1', username: 'supervisor', roles };
      next();
    };
  }

  beforeEach(() => {
    mockActivityRepo = {
      createApiLog: vi.fn().mockResolvedValue(undefined),
      getApiLogs: vi.fn().mockResolvedValue({ rows: [], nextCursor: null }),
      createActivityLog: vi.fn().mockResolvedValue(undefined),
      getActivityLogs: vi.fn().mockResolvedValue({ rows: [], nextCursor: null }),
    };
  });

  function buildApp(roles = ['supervisor']) {
    app = express();
    app.use(express.json());
    app.use(
      '/api/logs',
      createLogsRoutes({
        activityRepo: mockActivityRepo,
        authenticate: makeAuth(roles),
      })
    );
    return app;
  }

  describe('POST /api/logs/api', () => {
    it('returns 201 with valid body', async () => {
      buildApp();
      const res = await request(app)
        .post('/api/logs/api')
        .send({
          endpoint: '/api/test',
          method: 'GET',
          statusCode: 200,
          durationMs: 50,
        });

      expect(res.status).toBe(201);
      expect(mockActivityRepo.createApiLog).toHaveBeenCalled();
    });
  });

  describe('GET /api/logs/api', () => {
    it('returns { rows, nextCursor } structure', async () => {
      buildApp();
      const res = await request(app).get('/api/logs/api');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('rows');
      expect(res.body).toHaveProperty('nextCursor');
    });

    it('as packer-role returns 403', async () => {
      buildApp(['packer']);
      const res = await request(app).get('/api/logs/api');
      expect(res.status).toBe(403);
    });
  });

  describe('POST /api/logs/activity', () => {
    it('creates activity log', async () => {
      buildApp();
      const res = await request(app)
        .post('/api/logs/activity')
        .send({ action: 'test_action' });

      expect(res.status).toBe(201);
    });
  });
});
