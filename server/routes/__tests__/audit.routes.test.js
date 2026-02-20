'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createAuditRoutes = require('../audit.routes');

describe('Audit Log Routes', () => {
  let app;
  let mockAuditService;

  function makeAuth(roles) {
    return (req, _res, next) => {
      req.user = { id: '1', username: 'admin', roles };
      next();
    };
  }

  beforeEach(() => {
    mockAuditService = {
      getAuditLogs: vi.fn().mockResolvedValue({ total: 0, rows: [] }),
    };
  });

  function buildApp(roles = ['admin']) {
    app = express();
    app.use(express.json());
    app.use(
      '/api/audit-logs',
      createAuditRoutes({
        auditService: mockAuditService,
        authenticate: makeAuth(roles),
      })
    );
    return app;
  }

  it('GET /api/audit-logs as supervisor-role returns 403', async () => {
    buildApp(['supervisor']);
    const res = await request(app).get('/api/audit-logs');
    expect(res.status).toBe(403);
  });

  it('GET /api/audit-logs as admin returns 200 with { total, rows }', async () => {
    buildApp(['admin']);
    const res = await request(app).get('/api/audit-logs');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('rows');
  });

  it('passes query params to auditService', async () => {
    buildApp(['admin']);
    await request(app).get('/api/audit-logs?eventType=LOGIN_SUCCESS&limit=10');

    expect(mockAuditService.getAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'LOGIN_SUCCESS',
        limit: 10,
      })
    );
  });
});
