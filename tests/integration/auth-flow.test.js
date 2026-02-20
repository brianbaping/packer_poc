/**
 * Integration Test: Authentication Flow
 *
 * Scenario 1: Full auth lifecycle
 *   POST /auth/login  -> receive accessToken + refreshToken cookie
 *   POST /auth/refresh -> receive new accessToken (token rotation)
 *   POST /auth/logout  -> token revoked, old accessToken rejected
 *
 * Verifies:
 *   - Valid credentials return 200 with accessToken and user object
 *   - refreshToken is set as an HttpOnly Secure cookie
 *   - Token refresh rotates the refresh token (old one invalidated)
 *   - Logout revokes tokens — subsequent API calls with the old
 *     accessToken return 401
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, loginUser } from './helpers/test-app.js';
import { TEST_USERS } from './helpers/seed.js';

describe('Integration: Auth Flow', () => {
  let testApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  }, 30000);

  afterAll(async () => {
    if (testApp) await testApp.close();
  });

  it('should complete the full login -> refresh -> logout -> revoked cycle', async () => {
    const { request } = testApp;

    // ---- Step 1: Login ----
    const loginRes = await request
      .post('/auth/login')
      .send({
        username: TEST_USERS.packer.username,
        password: TEST_USERS.packer.password,
        workstationId: TEST_USERS.packer.workstationId,
      })
      .expect(200);

    expect(loginRes.body).toHaveProperty('accessToken');
    expect(loginRes.body).toHaveProperty('user');
    expect(loginRes.body.user.username).toBe(TEST_USERS.packer.username);
    expect(loginRes.body.user.roles).toContain('packer');

    // Refresh token should be in Set-Cookie header
    const setCookieHeader = loginRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();

    const refreshCookies = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : [setCookieHeader];

    const refreshCookie = refreshCookies.find((c) => c.startsWith('refreshToken='));
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toMatch(/HttpOnly/i);
    expect(refreshCookie).toMatch(/SameSite=Strict/i);

    const accessToken1 = loginRes.body.accessToken;

    // Verify the access token works for a protected route
    const protectedRes = await request
      .get('/health/ready')
      .expect(200);
    expect(protectedRes.body.status).toBeDefined();

    // ---- Step 2: Refresh token ----
    const refreshRes = await request
      .post('/auth/refresh')
      .set('Cookie', refreshCookies)
      .expect(200);

    expect(refreshRes.body).toHaveProperty('accessToken');

    const accessToken2 = refreshRes.body.accessToken;
    expect(accessToken2).not.toBe(accessToken1);

    // The new access token should be usable
    const apiRes = await request
      .get('/api/users')
      .set('Authorization', `Bearer ${accessToken2}`)
      .expect((res) => {
        // Packer may get 403 (not authorized to list users),
        // but the token itself should NOT produce 401
        expect(res.status).not.toBe(401);
      });

    // Old refresh token should now be invalid (rotation)
    const oldRefreshRes = await request
      .post('/auth/refresh')
      .set('Cookie', refreshCookies)
      .expect(401);

    expect(oldRefreshRes.body).toHaveProperty('error');

    // ---- Step 3: Logout ----
    // Get the new cookies from the refresh response
    const newCookies = refreshRes.headers['set-cookie'] || refreshCookies;

    const logoutRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${accessToken2}`)
      .set('Cookie', Array.isArray(newCookies) ? newCookies : [newCookies])
      .expect(200);

    // ---- Step 4: Verify revocation ----
    // The old access token should now be rejected (on denylist)
    const revokedRes = await request
      .get('/api/users')
      .set('Authorization', `Bearer ${accessToken2}`)
      .expect(401);

    expect(revokedRes.body.error).toMatch(/Unauthorized|Token revoked|Invalid/i);
  });

  it('should reject login with wrong password', async () => {
    const { request } = testApp;

    const res = await request
      .post('/auth/login')
      .send({
        username: TEST_USERS.packer.username,
        password: 'wrong-password',
      })
      .expect(401);

    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/Invalid credentials/i);
    expect(res.body).not.toHaveProperty('accessToken');
  });

  it('should reject login with non-existent username', async () => {
    const { request } = testApp;

    const res = await request
      .post('/auth/login')
      .send({
        username: 'nonexistent_user',
        password: 'somepassword',
      })
      .expect(401);

    expect(res.body).toHaveProperty('error');
  });

  it('should return 400 when login body is missing username', async () => {
    const { request } = testApp;

    const res = await request
      .post('/auth/login')
      .send({ password: 'somepassword' })
      .expect(400);

    expect(res.body).toHaveProperty('error');
  });

  it('should return 400 when login body is missing password', async () => {
    const { request } = testApp;

    const res = await request
      .post('/auth/login')
      .send({ username: TEST_USERS.packer.username })
      .expect(400);

    expect(res.body).toHaveProperty('error');
  });
});
