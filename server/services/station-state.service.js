'use strict';

/**
 * Station State Service
 *
 * Redis-backed station state manager with in-memory Map fallback.
 * Stores station data as Redis Hashes, tracks active station IDs in a Redis Set.
 * 24-hour TTL on station Hash keys.
 */

const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'station-state' });

const STATION_KEY_PREFIX = 'station:';
const ACTIVE_SET_KEY = 'stations:active';
const TTL_SECONDS = 24 * 60 * 60; // 24 hours

// Fields that are stored as numbers and need to be parsed on read
const NUMERIC_FIELDS = ['itemsPacked', 'boxesPacked', 'itemsPerMinute'];
const BOOLEAN_FIELDS = ['needsHelp', 'hasMessage'];

class StationStateService {
  /**
   * @param {Object} redis - RedisService instance
   */
  constructor(redis) {
    this._redis = redis;
    this._fallbackMap = new Map();
    this._useRedis = redis && !redis.isInMemoryMode;
  }

  /**
   * Set station state.
   * @param {string} stationId
   * @param {Object} stateObject
   */
  async set(stationId, stateObject) {
    const state = { ...stateObject, stationId, lastUpdate: new Date().toISOString() };

    if (this._useRedis) {
      try {
        const key = STATION_KEY_PREFIX + stationId;
        const flat = this._flatten(state);
        // RedisService.hset takes (key, field, value) — iterate each field
        for (const [field, value] of Object.entries(flat)) {
          await this._redis.hset(key, field, value);
        }
        await this._redis.expire(key, TTL_SECONDS);
        await this._redis.sadd(ACTIVE_SET_KEY, stationId);
        return;
      } catch (err) {
        log.warn({ err: err.message, stationId }, 'Redis set failed, using fallback');
      }
    }

    this._fallbackMap.set(stationId, state);
  }

  /**
   * Get station state.
   * @param {string} stationId
   * @returns {Promise<Object|null>}
   */
  async get(stationId) {
    if (this._useRedis) {
      try {
        const key = STATION_KEY_PREFIX + stationId;
        const data = await this._redis.hgetall(key);
        if (!data || Object.keys(data).length === 0) {
          return null;
        }
        return this._parse(data);
      } catch (err) {
        log.warn({ err: err.message, stationId }, 'Redis get failed, using fallback');
      }
    }

    return this._fallbackMap.get(stationId) || null;
  }

  /**
   * Delete station state.
   * @param {string} stationId
   */
  async delete(stationId) {
    if (this._useRedis) {
      try {
        await this._redis.del(STATION_KEY_PREFIX + stationId);
        await this._redis.srem(ACTIVE_SET_KEY, stationId);
        return;
      } catch (err) {
        log.warn({ err: err.message, stationId }, 'Redis delete failed, using fallback');
      }
    }

    this._fallbackMap.delete(stationId);
  }

  /**
   * Get all active station states.
   * @returns {Promise<Array<Object>>}
   */
  async getAll() {
    if (this._useRedis) {
      try {
        const stationIds = await this._redis.smembers(ACTIVE_SET_KEY);
        if (!stationIds || stationIds.length === 0) {
          return [];
        }

        const results = [];
        for (const id of stationIds) {
          const data = await this._redis.hgetall(STATION_KEY_PREFIX + id);
          if (data && Object.keys(data).length > 0) {
            results.push(this._parse(data));
          } else {
            // Clean up stale references
            await this._redis.srem(ACTIVE_SET_KEY, id);
          }
        }
        return results;
      } catch (err) {
        log.warn({ err: err.message }, 'Redis getAll failed, using fallback');
      }
    }

    return Array.from(this._fallbackMap.values());
  }

  /**
   * Find station by username.
   * @param {string} username
   * @returns {Promise<Object|null>}
   */
  async findByUsername(username) {
    const all = await this.getAll();
    return all.find((s) => s.username === username) || null;
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * Flatten an object so all values are strings (for Redis Hash).
   * @private
   */
  _flatten(obj) {
    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value === undefined || value === null) {
        result[key] = '';
      } else if (typeof value === 'boolean') {
        result[key] = value ? '1' : '0';
      } else {
        result[key] = String(value);
      }
    }
    return result;
  }

  /**
   * Parse a flat Redis Hash back to typed values.
   * @private
   */
  _parse(data) {
    const result = { ...data };
    for (const field of NUMERIC_FIELDS) {
      if (result[field] !== undefined && result[field] !== '') {
        result[field] = Number(result[field]);
      }
    }
    for (const field of BOOLEAN_FIELDS) {
      if (result[field] !== undefined) {
        result[field] = result[field] === '1' || result[field] === 'true';
      }
    }
    return result;
  }
}

module.exports = StationStateService;
