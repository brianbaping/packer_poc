'use strict';

/**
 * Security Audit Service
 *
 * Records security events to the packer.security_audit_log table.
 * All log() calls are fire-and-forget -- failures are caught internally.
 */

const { createChildLogger } = require('../observability/logger');

const auditLog = createChildLogger({ module: 'security-audit' });

/** @enum {string} Event type constants */
const AUDIT_EVENT_TYPES = Object.freeze({
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILURE: 'LOGIN_FAILURE',
  LOGOUT: 'LOGOUT',
  TOKEN_REFRESH: 'TOKEN_REFRESH',
  AUTH_DENIED: 'AUTH_DENIED',
  RATE_LIMIT_HIT: 'RATE_LIMIT_HIT',
  USER_CREATED: 'USER_CREATED',
  USER_UPDATED: 'USER_UPDATED',
  USER_DELETED: 'USER_DELETED',
  WEBSOCKET_AUTH: 'WEBSOCKET_AUTH',
  WEBSOCKET_AUTH_FAILED: 'WEBSOCKET_AUTH_FAILED',
});

class SecurityAuditService {
  /**
   * @param {Object} db - DatabaseService instance
   */
  constructor(db) {
    this._db = db;
  }

  /**
   * Log a security audit event (fire-and-forget).
   *
   * @param {Object} event
   * @param {string} event.eventType - One of AUDIT_EVENT_TYPES
   * @param {string} [event.userId] - UUID of the user
   * @param {string} [event.username] - Username
   * @param {string} [event.ipAddress] - IP address
   * @param {Object} [event.details] - Additional JSONB details
   */
  log({ eventType, userId = null, username = null, ipAddress = null, details = null }) {
    // Fire-and-forget: do not return or await
    this._insert({ eventType, userId, username, ipAddress, details }).catch((err) => {
      auditLog.warn({ err: err.message, eventType }, 'Failed to write security audit log');
    });
  }

  /**
   * Query audit logs with pagination.
   *
   * @param {Object} [options]
   * @param {string} [options.eventType]
   * @param {string} [options.userId]
   * @param {string} [options.startDate]
   * @param {string} [options.endDate]
   * @param {number} [options.limit=50]
   * @param {number} [options.offset=0]
   * @returns {Promise<{total: number, rows: Array}>}
   */
  async getAuditLogs({ eventType, userId, startDate, endDate, limit = 50, offset = 0 } = {}) {
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (eventType) {
      conditions.push(`event_type = $${paramIndex++}`);
      params.push(eventType);
    }
    if (userId) {
      conditions.push(`user_id = $${paramIndex++}`);
      params.push(userId);
    }
    if (startDate) {
      conditions.push(`occurred_at >= $${paramIndex++}`);
      params.push(startDate);
    }
    if (endDate) {
      conditions.push(`occurred_at <= $${paramIndex++}`);
      params.push(endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*)::int AS total FROM packer.security_audit_log ${whereClause}`;
    const countResult = await this._db.query(countSql, params);
    const total = countResult.rows[0]?.total || 0;

    const dataSql = `
      SELECT id, event_type, user_id, username, ip_address, details, occurred_at
      FROM packer.security_audit_log
      ${whereClause}
      ORDER BY occurred_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex++}
    `;
    const dataResult = await this._db.query(dataSql, [...params, limit, offset]);

    return { total, rows: dataResult.rows };
  }

  /**
   * @private
   */
  async _insert({ eventType, userId, username, ipAddress, details }) {
    const sql = `
      INSERT INTO packer.security_audit_log
        (event_type, user_id, username, ip_address, details)
      VALUES ($1, $2, $3, $4, $5)
    `;
    await this._db.query(sql, [
      eventType,
      userId,
      username,
      ipAddress,
      details ? JSON.stringify(details) : null,
    ]);
  }
}

module.exports = { SecurityAuditService, AUDIT_EVENT_TYPES };
