/**
 * Seed helpers for integration tests.
 *
 * Creates the two baseline test users used across all integration scenarios:
 *   - packer1   (role: packer)
 *   - supervisor1 (roles: supervisor, admin)
 *
 * Also provides helpers for seeding work sessions, activity data,
 * and other test fixtures.
 */

import pg from 'pg';
import bcrypt from 'bcrypt';

const BCRYPT_COST = 12;

/** Default test credentials */
export const TEST_USERS = {
  packer: {
    username: 'packer1',
    password: 'packer123',
    displayName: 'Test Packer',
    workstationId: 'WS-001',
    roles: ['packer'],
  },
  supervisor: {
    username: 'supervisor1',
    password: 'super123',
    displayName: 'Test Supervisor',
    workstationId: 'WS-SUPER',
    roles: ['supervisor', 'admin'],
  },
};

/**
 * Seeds baseline test data into the database.
 * @param {string} databaseUrl - PostgreSQL connection string
 */
export async function seedTestData(databaseUrl) {
  const pool = new pg.Pool({ connectionString: databaseUrl });

  try {
    // Hash passwords
    const [packerHash, supervisorHash] = await Promise.all([
      bcrypt.hash(TEST_USERS.packer.password, BCRYPT_COST),
      bcrypt.hash(TEST_USERS.supervisor.password, BCRYPT_COST),
    ]);

    // Insert packer user
    await pool.query(
      `INSERT INTO packer.users (username, password_hash, display_name, workstation_id, roles, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (username) DO NOTHING`,
      [
        TEST_USERS.packer.username,
        packerHash,
        TEST_USERS.packer.displayName,
        TEST_USERS.packer.workstationId,
        TEST_USERS.packer.roles,
      ]
    );

    // Insert supervisor user
    await pool.query(
      `INSERT INTO packer.users (username, password_hash, display_name, workstation_id, roles, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (username) DO NOTHING`,
      [
        TEST_USERS.supervisor.username,
        supervisorHash,
        TEST_USERS.supervisor.displayName,
        TEST_USERS.supervisor.workstationId,
        TEST_USERS.supervisor.roles,
      ]
    );
  } finally {
    await pool.end();
  }
}

/**
 * Seeds work sessions for reports testing.
 * Creates 3 sessions for today with known metrics.
 *
 * @param {string} databaseUrl - PostgreSQL connection string
 * @returns {Promise<Array<{id: string, packerUsername: string}>>} Created session IDs
 */
export async function seedWorkSessions(databaseUrl) {
  const pool = new pg.Pool({ connectionString: databaseUrl });

  try {
    const today = new Date();
    today.setHours(8, 0, 0, 0);

    const sessions = [
      {
        packerName: 'Test Packer',
        packerUsername: 'packer1',
        stationId: 'WS-001',
        loginTime: new Date(today),
        logoutTime: new Date(today.getTime() + 4 * 60 * 60 * 1000), // +4 hours
        itemsPacked: 120,
        boxesPacked: 15,
        activeMinutes: 200,
        maintenanceMinutes: 20,
        outOfWorkMinutes: 20,
      },
      {
        packerName: 'Test Packer',
        packerUsername: 'packer1',
        stationId: 'WS-001',
        loginTime: new Date(today.getTime() + 5 * 60 * 60 * 1000), // +5 hours
        logoutTime: new Date(today.getTime() + 8 * 60 * 60 * 1000), // +8 hours
        itemsPacked: 90,
        boxesPacked: 10,
        activeMinutes: 150,
        maintenanceMinutes: 15,
        outOfWorkMinutes: 15,
      },
      {
        packerName: 'Another Packer',
        packerUsername: 'packer1',
        stationId: 'WS-002',
        loginTime: new Date(today),
        logoutTime: new Date(today.getTime() + 6 * 60 * 60 * 1000), // +6 hours
        itemsPacked: 200,
        boxesPacked: 25,
        activeMinutes: 300,
        maintenanceMinutes: 30,
        outOfWorkMinutes: 30,
      },
    ];

    const createdSessions = [];

    for (const session of sessions) {
      const result = await pool.query(
        `INSERT INTO packer.work_sessions
           (packer_name, packer_username, station_id, login_time, logout_time,
            items_packed, boxes_packed, active_minutes, maintenance_minutes, out_of_work_minutes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          session.packerName,
          session.packerUsername,
          session.stationId,
          session.loginTime,
          session.logoutTime,
          session.itemsPacked,
          session.boxesPacked,
          session.activeMinutes,
          session.maintenanceMinutes,
          session.outOfWorkMinutes,
        ]
      );
      createdSessions.push({
        id: result.rows[0].id,
        packerUsername: session.packerUsername,
      });
    }

    return createdSessions;
  } finally {
    await pool.end();
  }
}

/**
 * Clears all data from transactional tables (preserves schema and users).
 * Useful for isolating test scenarios.
 *
 * @param {string} databaseUrl - PostgreSQL connection string
 */
export async function cleanTransactionalData(databaseUrl) {
  const pool = new pg.Pool({ connectionString: databaseUrl });

  try {
    await pool.query('DELETE FROM packer.error_reports');
    await pool.query('DELETE FROM packer.security_audit_log');
    await pool.query('DELETE FROM packer.refresh_tokens');
    await pool.query('DELETE FROM packer.activity_snapshots');
    await pool.query('DELETE FROM packer.status_logs');
    await pool.query('DELETE FROM packer.work_sessions');
  } finally {
    await pool.end();
  }
}
