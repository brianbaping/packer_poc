/**
 * Integration Test: Rate Limiting
 *
 * Scenario 4: Auth endpoint rate limiting
 *   Send 6 rapid POST /auth/login requests from the same IP ->
 *   the 6th should return 429 Too Many Requests
 *
 * Verifies:
 *   - The first 5 requests succeed (200 or 401 depending on credentials)
 *   - The 6th request within the 15-minute window is rejected with 429
 *   - The response includes a retryAfter indicator
 *   - Rate limits are enforced via Redis (shared across the application)
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp } from './helpers/test-app.js';

describe('Integration: Rate Limiting', () => {
  let testApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  }, 30000);

  afterAll(async () => {
    if (testApp) await testApp.close();
  });

  it('should return 429 on the 6th rapid login attempt', async () => {
    const { request } = testApp;

    const loginPayload = {
      username: 'ratelimit-test-user',
      password: 'doesnotmatter',
    };

    const results = [];

    // Fire 6 requests sequentially to ensure ordering
    for (let i = 0; i < 6; i++) {
      const res = await request
        .post('/auth/login')
        .send(loginPayload);
      results.push(res);
    }

    // The first 5 should NOT be 429
    // (they may be 401 since the user does not exist, but not rate-limited)
    for (let i = 0; i < 5; i++) {
      expect(results[i].status).not.toBe(429);
      // They should be 400 or 401 since the user doesn't exist
      expect([400, 401]).toContain(results[i].status);
    }

    // The 6th should be rate-limited
    expect(results[5].status).toBe(429);
    expect(results[5].body).toHaveProperty('error');
    expect(results[5].body.error).toMatch(/Too Many Requests/i);

    // Should have a retryAfter or retry-after header
    const retryAfter =
      results[5].headers['retry-after'] ||
      results[5].body.retryAfter;
    expect(retryAfter).toBeDefined();
  });

  it('should not rate limit health endpoints', async () => {
    const { request } = testApp;

    // Hit the health endpoint many times — it should not be rate-limited
    for (let i = 0; i < 10; i++) {
      const res = await request.get('/health/live');
      expect(res.status).toBe(200);
    }
  });
});
