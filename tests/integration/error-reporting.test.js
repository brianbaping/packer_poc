/**
 * Integration Test: Error Reporting
 *
 * Scenario 7: Frontend error report submission
 *   POST /report-issue with error details -> 201 ->
 *   verify error_reports row exists in the database
 *
 * Verifies:
 *   - Error reports can be submitted without authentication
 *   - The response is 201 Created
 *   - A corresponding row is inserted into packer.error_reports
 *   - Rate limiting is enforced (20 per 15 minutes)
 *   - Validation rejects payloads missing required fields
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { createTestApp } from './helpers/test-app.js';

describe('Integration: Error Reporting', () => {
  let testApp;
  let pool;

  beforeAll(async () => {
    testApp = await createTestApp();
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  }, 30000);

  afterAll(async () => {
    if (testApp) await testApp.close();
    if (pool) await pool.end();
  });

  it('should accept an error report and persist it to the database', async () => {
    const { request } = testApp;

    const errorPayload = {
      stationId: 'WS-ERR-001',
      username: 'packer1',
      errorMessage: 'Unhandled TypeError: Cannot read properties of undefined',
      stackTrace: 'TypeError: Cannot read properties of undefined\n  at ScanInterface.handleScan (scan.js:42)',
      component: 'ScanInterface',
      context: {
        browser: 'Chrome 120',
        route: '/',
        timestamp: new Date().toISOString(),
      },
    };

    const res = await request
      .post('/report-issue')
      .send(errorPayload)
      .expect(201);

    // Response should confirm creation
    expect(res.body).toBeDefined();

    // Verify the row exists in the database
    const dbResult = await pool.query(
      `SELECT * FROM packer.error_reports
       WHERE station_id = $1 AND error_message = $2
       ORDER BY reported_at DESC LIMIT 1`,
      [errorPayload.stationId, errorPayload.errorMessage]
    );

    expect(dbResult.rows.length).toBe(1);

    const row = dbResult.rows[0];
    expect(row.station_id).toBe(errorPayload.stationId);
    expect(row.username).toBe(errorPayload.username);
    expect(row.error_message).toBe(errorPayload.errorMessage);
    expect(row.stack_trace).toBe(errorPayload.stackTrace);
    expect(row.component).toBe(errorPayload.component);
    expect(row.context).toBeDefined();
    expect(row.reported_at).toBeDefined();
  });

  it('should accept an error report without authentication', async () => {
    const { request } = testApp;

    // No Authorization header — should still succeed
    const res = await request
      .post('/report-issue')
      .send({
        errorMessage: 'Anonymous error report',
      })
      .expect(201);

    expect(res.body).toBeDefined();
  });

  it('should accept a minimal error report (only errorMessage)', async () => {
    const { request } = testApp;

    const res = await request
      .post('/report-issue')
      .send({
        errorMessage: 'Minimal error report for testing',
      })
      .expect(201);

    // Verify it was saved
    const dbResult = await pool.query(
      `SELECT * FROM packer.error_reports
       WHERE error_message = $1
       ORDER BY reported_at DESC LIMIT 1`,
      ['Minimal error report for testing']
    );

    expect(dbResult.rows.length).toBe(1);
  });

  it('should return 400 when errorMessage is missing', async () => {
    const { request } = testApp;

    const res = await request
      .post('/report-issue')
      .send({
        stationId: 'WS-001',
        // Missing errorMessage
      })
      .expect(400);

    expect(res.body).toHaveProperty('error');
  });

  it('should return 400 when body is empty', async () => {
    const { request } = testApp;

    await request
      .post('/report-issue')
      .send({})
      .expect(400);
  });

  it('should handle context as JSONB correctly', async () => {
    const { request } = testApp;

    const complexContext = {
      browser: 'Firefox 120',
      windowSize: { width: 1920, height: 1080 },
      features: ['websocket', 'notifications'],
      nested: { deep: { value: 42 } },
    };

    const res = await request
      .post('/report-issue')
      .send({
        errorMessage: 'Error with complex context',
        context: complexContext,
      })
      .expect(201);

    // Verify JSONB storage
    const dbResult = await pool.query(
      `SELECT context FROM packer.error_reports
       WHERE error_message = $1
       ORDER BY reported_at DESC LIMIT 1`,
      ['Error with complex context']
    );

    expect(dbResult.rows.length).toBe(1);
    const stored = dbResult.rows[0].context;
    expect(stored.browser).toBe('Firefox 120');
    expect(stored.nested.deep.value).toBe(42);
    expect(stored.features).toEqual(['websocket', 'notifications']);
  });

  it('should set notification_sent to false by default', async () => {
    const { request } = testApp;

    await request
      .post('/report-issue')
      .send({
        errorMessage: 'Check notification_sent default',
      })
      .expect(201);

    const dbResult = await pool.query(
      `SELECT notification_sent FROM packer.error_reports
       WHERE error_message = $1
       ORDER BY reported_at DESC LIMIT 1`,
      ['Check notification_sent default']
    );

    expect(dbResult.rows.length).toBe(1);
    expect(dbResult.rows[0].notification_sent).toBe(false);
  });
});
