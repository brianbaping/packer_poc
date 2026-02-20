'use strict';

const { TABLE_NAMES } = require('../database/schema-registry');

/**
 * SessionRepository — CRUD operations for packer.work_sessions table.
 * All timestamps stored as TIMESTAMPTZ. Returns plain JS objects.
 */
class SessionRepository {
  /**
   * @param {import('../database/db').DatabaseService} db
   */
  constructor(db) {
    this._db = db;
  }

  /**
   * Create a new work session.
   * @param {object} data
   * @param {string} data.packerName
   * @param {string} data.packerUsername
   * @param {string} data.stationId
   * @param {string} [data.loginTime] - ISO date string, defaults to NOW()
   * @param {string} [data.userId]
   * @returns {Promise<object>}
   */
  async create(data) {
    const { packerName, packerUsername, stationId, loginTime, userId } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.WORK_SESSIONS}
       (packer_name, packer_username, station_id, login_time, user_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [packerName, packerUsername, stationId, loginTime || new Date().toISOString(), userId || null]
    );

    return rows[0];
  }

  /**
   * Close a work session with time breakdown data.
   * Updates all columns atomically.
   * @param {string} id - UUID
   * @param {object} data
   * @param {string} data.logoutTime - ISO date string
   * @param {number} data.itemsPacked
   * @param {number} data.boxesPacked
   * @param {number} data.activeMinutes
   * @param {number} data.maintenanceMinutes
   * @param {number} data.outOfWorkMinutes
   * @returns {Promise<object|null>}
   */
  async close(id, data) {
    const {
      logoutTime,
      itemsPacked,
      boxesPacked,
      activeMinutes,
      maintenanceMinutes,
      outOfWorkMinutes,
    } = data;

    const { rows } = await this._db.query(
      `UPDATE ${TABLE_NAMES.WORK_SESSIONS}
       SET logout_time = $1,
           items_packed = $2,
           boxes_packed = $3,
           active_minutes = $4,
           maintenance_minutes = $5,
           out_of_work_minutes = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [
        logoutTime,
        itemsPacked,
        boxesPacked,
        activeMinutes,
        maintenanceMinutes,
        outOfWorkMinutes,
        id,
      ]
    );

    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Find a session by ID.
   * @param {string} id - UUID
   * @returns {Promise<object|null>}
   */
  async findById(id) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS} WHERE id = $1`,
      [id]
    );

    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Find open sessions for a station (logout_time IS NULL).
   * @param {string} stationId
   * @returns {Promise<object|null>}
   */
  async findOpenByStation(stationId) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE station_id = $1 AND logout_time IS NULL
       ORDER BY login_time DESC
       LIMIT 1`,
      [stationId]
    );

    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Find open session for a username.
   * @param {string} username
   * @returns {Promise<object|null>}
   */
  async findOpenByUsername(username) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE packer_username = $1 AND logout_time IS NULL
       ORDER BY login_time DESC
       LIMIT 1`,
      [username]
    );

    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Find sessions within a date range, optionally filtered.
   * @param {string} startDate - ISO date string
   * @param {string} endDate - ISO date string
   * @param {object} [filters]
   * @param {string} [filters.packerUsername]
   * @param {string} [filters.stationId]
   * @returns {Promise<object[]>}
   */
  async findByDateRange(startDate, endDate, filters = {}) {
    const conditions = ['login_time >= $1', 'login_time < $2'];
    const params = [startDate, endDate];
    let paramIndex = 3;

    if (filters.packerUsername) {
      conditions.push(`packer_username = $${paramIndex}`);
      params.push(filters.packerUsername);
      paramIndex++;
    }

    if (filters.stationId) {
      conditions.push(`station_id = $${paramIndex}`);
      params.push(filters.stationId);
      paramIndex++;
    }

    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE ${conditions.join(' AND ')}
       ORDER BY login_time DESC`,
      params
    );

    return rows;
  }

  /**
   * Find all unclosed sessions (logout_time IS NULL).
   * @returns {Promise<object[]>}
   */
  async findUnclosed() {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE logout_time IS NULL
       ORDER BY login_time ASC`
    );

    return rows;
  }

  /**
   * Get today's aggregate stats for a packer.
   * Uses CURRENT_DATE for day boundary.
   * @param {string} packerUsername
   * @returns {Promise<object>}
   */
  async getTodayStats(packerUsername) {
    const { rows } = await this._db.query(
      `SELECT
         COUNT(*)::int AS sessions_count,
         COALESCE(SUM(items_packed), 0)::int AS total_items_packed,
         COALESCE(SUM(boxes_packed), 0)::int AS total_boxes_packed,
         COALESCE(SUM(active_minutes), 0)::numeric AS total_active_minutes,
         COALESCE(SUM(maintenance_minutes), 0)::numeric AS total_maintenance_minutes,
         COALESCE(SUM(out_of_work_minutes), 0)::numeric AS total_out_of_work_minutes
       FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE packer_username = $1
         AND login_time >= CURRENT_DATE
         AND login_time < CURRENT_DATE + INTERVAL '1 day'`,
      [packerUsername]
    );

    return rows[0];
  }

  /**
   * Find recent sessions for a packer.
   * @param {string} packerUsername
   * @param {number} [limit=10]
   * @returns {Promise<object[]>}
   */
  async findRecentByPacker(packerUsername, limit = 10) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.WORK_SESSIONS}
       WHERE packer_username = $1
       ORDER BY login_time DESC
       LIMIT $2`,
      [packerUsername, limit]
    );

    return rows;
  }
}

module.exports = { SessionRepository };
