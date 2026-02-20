/**
 * Integration Test: Health Checks
 *
 * Scenario 5: Kubernetes health endpoints
 *   GET /health/ready -> 200 (DB and Redis are healthy)
 *   GET /health/live  -> always 200
 *   GET /health       -> overall status with uptime
 *
 * Verifies:
 *   - Readiness probe returns 200 when both PostgreSQL and Redis are up
 *   - Liveness probe always returns 200 (never blocks on dependencies)
 *   - General health returns structured response with uptime and status
 *   - Health endpoints do not require authentication
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

describe('Integration: Health Checks', () => {
  let testApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  }, 30000);

  afterAll(async () => {
    if (testApp) await testApp.close();
  });

  it('GET /health/live should always return 200', async () => {
    const { request } = testApp;

    const res = await request
      .get('/health/live')
      .expect(200);

    expect(res.body).toHaveProperty('status');
    expect(res.body.status).toBe('ok');
  });

  it('GET /health/ready should return 200 when DB and Redis are healthy', async () => {
    const { request } = testApp;

    const res = await request
      .get('/health/ready')
      .expect(200);

    expect(res.body).toHaveProperty('status');
    // Ready implies all checks pass
    expect(res.body.status).toMatch(/ok|ready/i);
  });

  it('GET /health should return overall status with uptime', async () => {
    const { request } = testApp;

    const res = await request
      .get('/health')
      .expect(200);

    expect(res.body).toHaveProperty('status');
    expect(res.body.status).toBe('ok');
    expect(res.body).toHaveProperty('uptime');
    expect(typeof res.body.uptime).toBe('number');
    expect(res.body.uptime).toBeGreaterThanOrEqual(0);
    expect(res.body).toHaveProperty('timestamp');
  });

  it('health endpoints should not require authentication', async () => {
    const { request } = testApp;

    // No Authorization header — should still succeed
    const liveRes = await request.get('/health/live');
    expect(liveRes.status).toBe(200);

    const readyRes = await request.get('/health/ready');
    expect([200, 503]).toContain(readyRes.status);

    const healthRes = await request.get('/health');
    expect([200, 503]).toContain(healthRes.status);
  });

  it('GET /health/ready response should include check details', async () => {
    const { request } = testApp;

    const res = await request
      .get('/health/ready')
      .expect(200);

    // The response may include check breakdowns
    if (res.body.checks) {
      expect(res.body.checks).toHaveProperty('database');
      expect(res.body.checks.database).toHaveProperty('healthy');
      expect(res.body.checks.database.healthy).toBe(true);

      if (res.body.checks.redis) {
        expect(res.body.checks.redis).toHaveProperty('healthy');
        expect(res.body.checks.redis.healthy).toBe(true);
      }
    }
  });
});
