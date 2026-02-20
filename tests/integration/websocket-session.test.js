/**
 * Integration Test: WebSocket Session Lifecycle
 *
 * Scenario 3: Real-time station management via Socket.IO
 *   Connect with valid JWT -> emit register-station -> verify DB session
 *   -> emit station-status -> verify status_log -> disconnect -> verify
 *   session closed in DB
 *
 * Verifies:
 *   - WebSocket connection requires valid JWT
 *   - register-station creates a work_session row
 *   - station-status inserts a status_log entry
 *   - disconnect closes the open session
 *   - Station state is broadcast to supervisors
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { createTestApp, loginUser } from './helpers/test-app.js';
import {
  createSocketClient,
  emitAndWait,
  waitForEvent,
  disconnectSocket,
} from './helpers/ws-client.js';
import { TEST_USERS } from './helpers/seed.js';

describe('Integration: WebSocket Session Lifecycle', () => {
  let testApp;
  let pool;

  beforeAll(async () => {
    testApp = await createTestApp();
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  }, 30000);

  afterAll(async () => {
    if (testApp) {
      await testApp.close();
    }
    if (pool) {
      await pool.end();
    }
  });

  it('should reject WebSocket connection without a token', async () => {
    const { baseUrl } = testApp;

    await expect(createSocketClient(baseUrl, undefined)).rejects.toThrow(
      /Authentication failed|connect_error/i
    );
  });

  it('should reject WebSocket connection with an invalid token', async () => {
    const { baseUrl } = testApp;

    await expect(createSocketClient(baseUrl, 'invalid.jwt.token')).rejects.toThrow(
      /Authentication failed|connect_error/i
    );
  });

  it('should complete register-station -> status-update -> disconnect lifecycle', async () => {
    const { request, baseUrl } = testApp;

    // Login to get a valid JWT
    const { accessToken } = await loginUser(request, {
      username: TEST_USERS.packer.username,
      password: TEST_USERS.packer.password,
      workstationId: TEST_USERS.packer.workstationId,
    });

    // Connect via WebSocket
    const socket = await createSocketClient(baseUrl, accessToken);

    try {
      // ---- Step 1: Register station ----
      const stationData = {
        stationId: 'WS-INT-001',
        username: TEST_USERS.packer.username,
        displayName: TEST_USERS.packer.displayName,
      };

      // Emit register-station and wait for confirmation
      const registerResult = await emitAndWait(
        socket,
        'register-station',
        stationData,
        'station-registered',
        10000
      );

      expect(registerResult).toBeDefined();

      // Allow time for DB write
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify a work_session was created in the DB
      const sessionQuery = await pool.query(
        `SELECT * FROM packer.work_sessions
         WHERE station_id = $1 AND logout_time IS NULL
         ORDER BY login_time DESC LIMIT 1`,
        ['WS-INT-001']
      );
      expect(sessionQuery.rows.length).toBeGreaterThanOrEqual(1);
      const sessionRow = sessionQuery.rows[0];
      expect(sessionRow.packer_username).toBe(TEST_USERS.packer.username);
      expect(sessionRow.logout_time).toBeNull();

      // ---- Step 2: Emit station-status ----
      socket.emit('station-status', {
        stationId: 'WS-INT-001',
        status: 'active',
        itemsPacked: 10,
        boxesPacked: 1,
        itemsPerMinute: 2.5,
      });

      // Allow time for DB write
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify a status_log was inserted
      const statusQuery = await pool.query(
        `SELECT * FROM packer.status_logs
         WHERE session_id = $1
         ORDER BY logged_at DESC LIMIT 1`,
        [sessionRow.id]
      );
      expect(statusQuery.rows.length).toBeGreaterThanOrEqual(1);
      expect(statusQuery.rows[0].status).toBe('active');

      // ---- Step 3: Disconnect ----
      await disconnectSocket(socket);

      // Allow time for cleanup
      await new Promise((resolve) => setTimeout(resolve, 1000));

      // Verify the session was closed
      const closedSessionQuery = await pool.query(
        `SELECT * FROM packer.work_sessions WHERE id = $1`,
        [sessionRow.id]
      );
      expect(closedSessionQuery.rows.length).toBe(1);
      expect(closedSessionQuery.rows[0].logout_time).not.toBeNull();
    } catch (err) {
      // Clean up socket on failure
      await disconnectSocket(socket);
      throw err;
    }
  });

  it('should broadcast station state to supervisor on register-station', async () => {
    const { request, baseUrl } = testApp;

    // Login supervisor
    const supLogin = await loginUser(request, {
      username: TEST_USERS.supervisor.username,
      password: TEST_USERS.supervisor.password,
    });

    // Login packer
    const packLogin = await loginUser(request, {
      username: TEST_USERS.packer.username,
      password: TEST_USERS.packer.password,
      workstationId: TEST_USERS.packer.workstationId,
    });

    // Connect supervisor socket
    const supSocket = await createSocketClient(baseUrl, supLogin.accessToken);

    // Connect packer socket
    const packSocket = await createSocketClient(baseUrl, packLogin.accessToken);

    try {
      // Supervisor requests all stations (joins the supervisor room)
      supSocket.emit('get-all-stations');

      // Set up listener for broadcast on supervisor
      const broadcastPromise = waitForEvent(supSocket, 'all-stations', 10000);

      // Packer registers station
      packSocket.emit('register-station', {
        stationId: 'WS-BROADCAST-001',
        username: TEST_USERS.packer.username,
        displayName: TEST_USERS.packer.displayName,
      });

      // Supervisor should receive station broadcast
      const stationsBroadcast = await broadcastPromise;
      expect(stationsBroadcast).toBeDefined();
      expect(Array.isArray(stationsBroadcast)).toBe(true);

      // At least one station should be in the list
      const found = stationsBroadcast.find((s) => s.stationId === 'WS-BROADCAST-001');
      expect(found).toBeDefined();
      expect(found.username).toBe(TEST_USERS.packer.username);
    } finally {
      await disconnectSocket(supSocket);
      await disconnectSocket(packSocket);
    }
  });
});
