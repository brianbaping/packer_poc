'use strict';

const { TABLE_NAMES } = require('../database/schema-registry');

/**
 * UserSettingsRepository — key-value settings per user stored as JSONB.
 * Uses INSERT ... ON CONFLICT for upsert.
 * Returns plain JS objects.
 */
class UserSettingsRepository {
  /**
   * @param {import('../database/db').DatabaseService} db
   */
  constructor(db) {
    this._db = db;
  }

  /**
   * Get a single setting value for a user.
   * @param {string} userId - UUID
   * @param {string} settingKey
   * @returns {Promise<*|null>} The raw JS value or null if not found
   */
  async get(userId, settingKey) {
    const { rows } = await this._db.query(
      `SELECT setting_value FROM ${TABLE_NAMES.USER_SETTINGS}
       WHERE user_id = $1 AND setting_key = $2`,
      [userId, settingKey]
    );

    if (rows.length === 0) {
      return null;
    }

    return rows[0].setting_value;
  }

  /**
   * Set (upsert) a setting value for a user.
   * Uses INSERT ... ON CONFLICT (user_id, setting_key) DO UPDATE.
   * @param {string} userId - UUID
   * @param {string} settingKey
   * @param {*} value - Any JSON-serializable value
   * @returns {Promise<object>}
   */
  async set(userId, settingKey, value) {
    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.USER_SETTINGS} (user_id, setting_key, setting_value)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, setting_key)
       DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()
       RETURNING *`,
      [userId, settingKey, JSON.stringify(value)]
    );

    return rows[0];
  }

  /**
   * Get all settings for a user as a flat { settingKey: value } object.
   * @param {string} userId - UUID
   * @returns {Promise<Record<string, *>>}
   */
  async getAll(userId) {
    const { rows } = await this._db.query(
      `SELECT setting_key, setting_value FROM ${TABLE_NAMES.USER_SETTINGS}
       WHERE user_id = $1
       ORDER BY setting_key ASC`,
      [userId]
    );

    const result = {};
    for (const row of rows) {
      result[row.setting_key] = row.setting_value;
    }
    return result;
  }

  /**
   * Delete a specific setting for a user.
   * @param {string} userId - UUID
   * @param {string} settingKey
   * @returns {Promise<boolean>} true if a row was deleted
   */
  async delete(userId, settingKey) {
    const result = await this._db.query(
      `DELETE FROM ${TABLE_NAMES.USER_SETTINGS}
       WHERE user_id = $1 AND setting_key = $2`,
      [userId, settingKey]
    );

    return (result.rowCount || 0) > 0;
  }
}

module.exports = { UserSettingsRepository };
