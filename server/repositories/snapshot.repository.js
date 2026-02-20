'use strict';

const { TABLE_NAMES } = require('../database/schema-registry');

/**
 * SnapshotRepository — CRUD operations for packer.activity_snapshots.
 * Returns plain JS objects.
 */
class SnapshotRepository {
  /**
   * @param {import('../database/db').DatabaseService} db
   */
  constructor(db) {
    this._db = db;
  }

  /**
   * Create an activity snapshot.
   * @param {object} data
   * @param {string} data.sessionId
   * @param {string} [data.capturedAt] - ISO date string, defaults to NOW()
   * @param {number} data.itemsPacked
   * @param {number} data.boxesPacked
   * @param {number} data.itemsPerMinute
   * @param {string} [data.status]
   * @returns {Promise<object>}
   */
  async create(data) {
    const { sessionId, capturedAt, itemsPacked, boxesPacked, itemsPerMinute, status } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.ACTIVITY_SNAPSHOTS}
       (session_id, captured_at, items_packed, boxes_packed, items_per_minute, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        sessionId,
        capturedAt || new Date().toISOString(),
        itemsPacked,
        boxesPacked,
        itemsPerMinute,
        status || null,
      ]
    );

    return rows[0];
  }

  /**
   * Find all snapshots for a session.
   * @param {string} sessionId
   * @returns {Promise<object[]>}
   */
  async findBySession(sessionId) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.ACTIVITY_SNAPSHOTS}
       WHERE session_id = $1
       ORDER BY captured_at ASC`,
      [sessionId]
    );

    return rows;
  }

  /**
   * Find snapshots within a date range.
   * @param {string} startDate - ISO date string
   * @param {string} endDate - ISO date string
   * @returns {Promise<object[]>}
   */
  async findByDateRange(startDate, endDate) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.ACTIVITY_SNAPSHOTS}
       WHERE captured_at >= $1 AND captured_at < $2
       ORDER BY captured_at ASC`,
      [startDate, endDate]
    );

    return rows;
  }

  /**
   * Delete snapshots older than a given date via batch DELETE.
   * @param {Date} date
   * @returns {Promise<number>} count of deleted rows
   */
  async deleteOlderThan(date) {
    const result = await this._db.query(
      `DELETE FROM ${TABLE_NAMES.ACTIVITY_SNAPSHOTS}
       WHERE captured_at < $1`,
      [date.toISOString()]
    );

    return result.rowCount || 0;
  }

  /**
   * Get the latest snapshot for a session.
   * @param {string} sessionId
   * @returns {Promise<object|null>}
   */
  async getLatestBySession(sessionId) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.ACTIVITY_SNAPSHOTS}
       WHERE session_id = $1
       ORDER BY captured_at DESC
       LIMIT 1`,
      [sessionId]
    );

    return rows.length > 0 ? rows[0] : null;
  }
}

module.exports = { SnapshotRepository };
