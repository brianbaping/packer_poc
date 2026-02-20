'use strict';

const { TABLE_NAMES } = require('../database/schema-registry');

/**
 * ActivityRepository — unified data access for activity_logs, api_logs, and status_logs.
 * Supports cursor-based pagination for log tables.
 * Returns plain JS objects.
 */
class ActivityRepository {
  /**
   * @param {import('../database/db').DatabaseService} db
   */
  constructor(db) {
    this._db = db;
  }

  /**
   * Create an activity log entry.
   * @param {object} data
   * @param {string} [data.userId]
   * @param {string} data.action
   * @param {object} [data.data]
   * @param {string} [data.sessionId]
   * @returns {Promise<object>}
   */
  async createActivityLog(data) {
    const { userId, action, data: logData, sessionId } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.ACTIVITY_LOGS} (user_id, action, data, session_id)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId || null, action, logData ? JSON.stringify(logData) : null, sessionId || null]
    );

    return rows[0];
  }

  /**
   * Create a status log entry for a session.
   * @param {object} data
   * @param {string} data.sessionId
   * @param {string} data.status
   * @param {string} [data.loggedAt] - ISO date string, defaults to NOW()
   * @returns {Promise<object>}
   */
  async createStatusLog(data) {
    const { sessionId, status, loggedAt } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.STATUS_LOGS} (session_id, status, logged_at)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [sessionId, status, loggedAt || new Date().toISOString()]
    );

    return rows[0];
  }

  /**
   * Create an API log entry.
   * @param {object} data
   * @param {string} [data.stationId]
   * @param {string} [data.username]
   * @param {string} data.endpoint
   * @param {string} data.method
   * @param {number} [data.statusCode]
   * @param {number} [data.durationMs]
   * @param {object} [data.requestPayload]
   * @param {object} [data.responsePayload]
   * @param {string} [data.error]
   * @returns {Promise<object>}
   */
  async createApiLog(data) {
    const {
      stationId,
      username,
      endpoint,
      method,
      statusCode,
      durationMs,
      requestPayload,
      responsePayload,
      error,
    } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.API_LOGS}
       (station_id, username, endpoint, method, status_code, duration_ms, request_payload, response_payload, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        stationId || null,
        username || null,
        endpoint,
        method,
        statusCode || null,
        durationMs || null,
        requestPayload ? JSON.stringify(requestPayload) : null,
        responsePayload ? JSON.stringify(responsePayload) : null,
        error || null,
      ]
    );

    return rows[0];
  }

  /**
   * Get activity logs with cursor-based pagination.
   * @param {object} [options]
   * @param {string} [options.userId]
   * @param {string} [options.sessionId]
   * @param {string} [options.startDate]
   * @param {string} [options.endDate]
   * @param {string} [options.cursor] - UUID of last item from previous page
   * @param {number} [options.limit=50]
   * @returns {Promise<{rows: object[], nextCursor: string|null}>}
   */
  async getActivityLogs(options = {}) {
    const { userId, sessionId, startDate, endDate, cursor, limit = 50 } = options;
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (userId) {
      conditions.push(`user_id = $${paramIndex++}`);
      params.push(userId);
    }

    if (sessionId) {
      conditions.push(`session_id = $${paramIndex++}`);
      params.push(sessionId);
    }

    if (startDate) {
      conditions.push(`logged_at >= $${paramIndex++}`);
      params.push(startDate);
    }

    if (endDate) {
      conditions.push(`logged_at < $${paramIndex++}`);
      params.push(endDate);
    }

    if (cursor) {
      conditions.push(
        `(logged_at, id) < (SELECT logged_at, id FROM ${TABLE_NAMES.ACTIVITY_LOGS} WHERE id = $${paramIndex++})`
      );
      params.push(cursor);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Fetch one extra row to determine if there's a next page
    params.push(limit + 1);

    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.ACTIVITY_LOGS}
       ${whereClause}
       ORDER BY logged_at DESC, id DESC
       LIMIT $${paramIndex}`,
      params
    );

    const hasMore = rows.length > limit;
    const resultRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? resultRows[resultRows.length - 1].id : null;

    return { rows: resultRows, nextCursor };
  }

  /**
   * Get API logs with cursor-based pagination.
   * @param {object} [options]
   * @param {string} [options.stationId]
   * @param {string} [options.startDate]
   * @param {string} [options.endDate]
   * @param {string} [options.cursor]
   * @param {number} [options.limit=50]
   * @returns {Promise<{rows: object[], nextCursor: string|null}>}
   */
  async getApiLogs(options = {}) {
    const { stationId, startDate, endDate, cursor, limit = 50 } = options;
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (stationId) {
      conditions.push(`station_id = $${paramIndex++}`);
      params.push(stationId);
    }

    if (startDate) {
      conditions.push(`logged_at >= $${paramIndex++}`);
      params.push(startDate);
    }

    if (endDate) {
      conditions.push(`logged_at < $${paramIndex++}`);
      params.push(endDate);
    }

    if (cursor) {
      conditions.push(
        `(logged_at, id) < (SELECT logged_at, id FROM ${TABLE_NAMES.API_LOGS} WHERE id = $${paramIndex++})`
      );
      params.push(cursor);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    params.push(limit + 1);

    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.API_LOGS}
       ${whereClause}
       ORDER BY logged_at DESC, id DESC
       LIMIT $${paramIndex}`,
      params
    );

    const hasMore = rows.length > limit;
    const resultRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? resultRows[resultRows.length - 1].id : null;

    return { rows: resultRows, nextCursor };
  }

  /**
   * Get status logs for a session ordered by logged_at ASC.
   * @param {string} sessionId
   * @returns {Promise<object[]>}
   */
  async getStatusLogsBySession(sessionId) {
    const { rows } = await this._db.query(
      `SELECT * FROM ${TABLE_NAMES.STATUS_LOGS}
       WHERE session_id = $1
       ORDER BY logged_at ASC`,
      [sessionId]
    );

    return rows;
  }

  /**
   * Drop old monthly partitions for a partitioned table.
   * Constructs DROP TABLE for partitions older than beforeDate.
   * @param {string} tableName - base table name (e.g., 'packer.api_logs')
   * @param {Date} beforeDate - drop partitions ending before this date
   * @returns {Promise<string[]>} - list of dropped partition names
   */
  async deleteOldPartitions(tableName, beforeDate) {
    const dropped = [];
    const targetDate = new Date(beforeDate);

    // Look back up to 24 months for potential partitions to drop
    for (let i = 24; i >= 0; i--) {
      const partitionDate = new Date(targetDate);
      partitionDate.setMonth(partitionDate.getMonth() - i);

      // Only drop partitions whose end date is before the target
      const partitionEnd = new Date(partitionDate.getFullYear(), partitionDate.getMonth() + 1, 1);
      if (partitionEnd >= targetDate) {
        continue;
      }

      const suffix = `${partitionDate.getFullYear()}_${String(partitionDate.getMonth() + 1).padStart(2, '0')}`;
      const partitionName = `${tableName}_${suffix}`;

      try {
        await this._db.query(`DROP TABLE IF EXISTS ${partitionName}`);
        dropped.push(partitionName);
      } catch (err) {
        // Partition may not exist; continue
      }
    }

    return dropped;
  }

  /**
   * Delete status logs older than a given date in batches.
   * @param {Date} beforeDate
   * @param {number} [batchSize=1000]
   * @returns {Promise<number>} total count of deleted rows
   */
  async deleteOldStatusLogs(beforeDate, batchSize = 1000) {
    let totalDeleted = 0;
    let deleted;

    do {
      const result = await this._db.query(
        `DELETE FROM ${TABLE_NAMES.STATUS_LOGS}
         WHERE id IN (
           SELECT id FROM ${TABLE_NAMES.STATUS_LOGS}
           WHERE logged_at < $1
           LIMIT $2
         )`,
        [beforeDate.toISOString(), batchSize]
      );

      deleted = result.rowCount || 0;
      totalDeleted += deleted;
    } while (deleted === batchSize);

    return totalDeleted;
  }
}

module.exports = { ActivityRepository };
