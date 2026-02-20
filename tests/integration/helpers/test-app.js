/**
 * Test application helper.
 *
 * Creates and starts the full Express + Socket.IO application for
 * integration testing.  Exposes the HTTP base URL, a supertest agent,
 * and a socket.io-client factory.
 */

import { createServer } from 'http';
import supertest from 'supertest';

/** @type {import('http').Server | null} */
let httpServer = null;

/** @type {string} */
let baseUrl = '';

/**
 * Boots the application and returns test utilities.
 * The server listens on an OS-assigned port.
 *
 * @returns {Promise<{
 *   app: import('express').Express,
 *   server: import('http').Server,
 *   baseUrl: string,
 *   request: import('supertest').Agent,
 *   close: () => Promise<void>,
 * }>}
 */
export async function createTestApp() {
  // Import the application factory (not the auto-listening entry point)
  // The server bootstrap should export a createApp function for testing
  const { createApp } = await import('../../../server/server.js');

  const { app, io } = await createApp();
  httpServer = createServer(app);

  // Attach Socket.IO to the HTTP server
  if (io) {
    io.attach(httpServer);
  }

  await new Promise((resolve) => {
    httpServer.listen(0, () => {
      const address = httpServer.address();
      baseUrl = `http://localhost:${address.port}`;
      resolve();
    });
  });

  const request = supertest(httpServer);

  return {
    app,
    server: httpServer,
    baseUrl,
    request,
    close: async () => {
      if (io) {
        await new Promise((resolve) => io.close(resolve));
      }
      await new Promise((resolve) => httpServer.close(resolve));
      httpServer = null;
    },
  };
}

/**
 * Utility to log in a test user and return the access token + cookies.
 *
 * @param {import('supertest').Agent} request - supertest agent
 * @param {{ username: string, password: string, workstationId?: string }} credentials
 * @returns {Promise<{ accessToken: string, cookies: string[], user: object }>}
 */
export async function loginUser(request, { username, password, workstationId }) {
  const res = await request
    .post('/auth/login')
    .send({ username, password, workstationId })
    .expect(200);

  const cookies = res.headers['set-cookie'] || [];

  return {
    accessToken: res.body.accessToken,
    cookies: Array.isArray(cookies) ? cookies : [cookies],
    user: res.body.user,
  };
}

/**
 * Creates an authenticated supertest agent (with cookie jar).
 *
 * @param {string} baseUrl
 * @param {{ username: string, password: string, workstationId?: string }} credentials
 * @returns {Promise<{ agent: import('supertest').Agent, accessToken: string, user: object }>}
 */
export async function createAuthenticatedAgent(baseUrl, credentials) {
  const agent = supertest.agent(baseUrl);

  const res = await agent
    .post('/auth/login')
    .send(credentials)
    .expect(200);

  return {
    agent,
    accessToken: res.body.accessToken,
    user: res.body.user,
  };
}
