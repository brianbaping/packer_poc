'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createErrorReportRoutes = require('../error-report.routes');

vi.mock('../../services/notification.service', () => ({
  notifyErrorReport: vi.fn().mockReturnValue({ type: 'ERROR_REPORT' }),
}));

describe('Error Report Routes', () => {
  let app;
  let mockDb, mockNotificationService;

  beforeEach(() => {
    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    mockNotificationService = {
      sendToTopic: vi.fn().mockResolvedValue(true),
    };

    app = express();
    app.use(express.json());
    app.use(
      '/report-issue',
      createErrorReportRoutes({
        db: mockDb,
        notificationService: mockNotificationService,
      })
    );
  });

  it('POST /report-issue with no auth header returns 201', async () => {
    const res = await request(app)
      .post('/report-issue')
      .send({ errorMessage: 'Something broke' });

    expect(res.status).toBe(201);
    expect(res.body.message).toBe('Error report submitted');
  });

  it('inserts record to error_reports table', async () => {
    await request(app)
      .post('/report-issue')
      .send({
        stationId: 'ST-01',
        username: 'alice',
        errorMessage: 'Crash',
        stackTrace: 'Error at line 1',
        component: 'ScanInterface',
      });

    expect(mockDb.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO packer.error_reports'),
      expect.arrayContaining(['ST-01', 'alice', 'Crash', 'Error at line 1', 'ScanInterface'])
    );
  });

  it('returns 400 when errorMessage is missing', async () => {
    const res = await request(app)
      .post('/report-issue')
      .send({ stationId: 'ST-01' });

    expect(res.status).toBe(400);
  });
});
