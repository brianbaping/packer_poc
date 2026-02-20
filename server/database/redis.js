'use strict';

/**
 * RedisService — wraps ioredis for Redis operations.
 * Falls back to in-memory Map when REDIS_URL is not set (local dev mode).
 *
 * Provides: get, set, del, hget, hset, hdel, hgetall, smembers, sadd, srem,
 * healthCheck, initialize, shutdown.
 */
class RedisService {
  /**
   * @param {string|null} redisUrl - Redis connection URL or null for in-memory fallback
   * @param {object} [logger] - pino-compatible logger instance
   */
  constructor(redisUrl, logger) {
    this._redisUrl = redisUrl || null;
    this._logger = logger || console;
    this._client = null;
    this._inMemory = !this._redisUrl;
    this._store = new Map(); // in-memory key-value store
    this._hashStore = new Map(); // in-memory hash store
    this._setStore = new Map(); // in-memory set store
    this._ttlTimers = new Map(); // TTL timers for in-memory mode
  }

  /**
   * Whether this service is running in in-memory fallback mode.
   * @returns {boolean}
   */
  get isInMemoryMode() {
    return this._inMemory;
  }

  /**
   * Initialize the Redis connection (or in-memory fallback).
   * @returns {Promise<void>}
   */
  async initialize() {
    if (this._inMemory) {
      this._logger.info('RedisService initialized in in-memory fallback mode (no REDIS_URL)');
      return;
    }

    try {
      const Redis = require('ioredis');
      this._client = new Redis(this._redisUrl, {
        maxRetriesPerRequest: 3,
        retryStrategy(times) {
          const delay = Math.min(times * 500, 5000);
          return delay;
        },
        lazyConnect: true,
      });

      await this._client.connect();
      this._logger.info('Redis connection established');
    } catch (err) {
      this._logger.warn({ err }, 'Redis connection failed, falling back to in-memory mode');
      this._inMemory = true;
      this._client = null;
    }
  }

  /**
   * Get a value by key.
   * @param {string} key
   * @returns {Promise<string|null>}
   */
  async get(key) {
    if (this._inMemory) {
      return this._store.get(key) || null;
    }
    return this._client.get(key);
  }

  /**
   * Set a key-value pair with optional TTL in seconds.
   * @param {string} key
   * @param {string} value
   * @param {number} [ttlSeconds] - Time to live in seconds
   * @returns {Promise<void>}
   */
  async set(key, value, ttlSeconds) {
    if (this._inMemory) {
      this._store.set(key, value);
      if (ttlSeconds) {
        // Clear any existing TTL timer
        if (this._ttlTimers.has(key)) {
          clearTimeout(this._ttlTimers.get(key));
        }
        this._ttlTimers.set(
          key,
          setTimeout(() => {
            this._store.delete(key);
            this._ttlTimers.delete(key);
          }, ttlSeconds * 1000)
        );
      }
      return;
    }
    if (ttlSeconds) {
      await this._client.set(key, value, 'EX', ttlSeconds);
    } else {
      await this._client.set(key, value);
    }
  }

  /**
   * Delete a key.
   * @param {string} key
   * @returns {Promise<number>}
   */
  async del(key) {
    if (this._inMemory) {
      if (this._ttlTimers.has(key)) {
        clearTimeout(this._ttlTimers.get(key));
        this._ttlTimers.delete(key);
      }
      return this._store.delete(key) ? 1 : 0;
    }
    return this._client.del(key);
  }

  /**
   * Get a hash field value.
   * @param {string} key
   * @param {string} field
   * @returns {Promise<string|null>}
   */
  async hget(key, field) {
    if (this._inMemory) {
      const hash = this._hashStore.get(key);
      return hash ? hash.get(field) || null : null;
    }
    return this._client.hget(key, field);
  }

  /**
   * Set a hash field value.
   * @param {string} key
   * @param {string} field
   * @param {string} value
   * @returns {Promise<void>}
   */
  async hset(key, field, value) {
    if (this._inMemory) {
      if (!this._hashStore.has(key)) {
        this._hashStore.set(key, new Map());
      }
      this._hashStore.get(key).set(field, value);
      return;
    }
    await this._client.hset(key, field, value);
  }

  /**
   * Delete a hash field.
   * @param {string} key
   * @param {string} field
   * @returns {Promise<number>}
   */
  async hdel(key, field) {
    if (this._inMemory) {
      const hash = this._hashStore.get(key);
      if (hash) {
        const deleted = hash.delete(field) ? 1 : 0;
        if (hash.size === 0) {
          this._hashStore.delete(key);
        }
        return deleted;
      }
      return 0;
    }
    return this._client.hdel(key, field);
  }

  /**
   * Get all fields and values of a hash.
   * @param {string} key
   * @returns {Promise<Record<string, string>|null>}
   */
  async hgetall(key) {
    if (this._inMemory) {
      const hash = this._hashStore.get(key);
      if (!hash || hash.size === 0) {
        return null;
      }
      const obj = {};
      for (const [field, value] of hash) {
        obj[field] = value;
      }
      return obj;
    }
    const result = await this._client.hgetall(key);
    return result && Object.keys(result).length > 0 ? result : null;
  }

  /**
   * Get all members of a set.
   * @param {string} key
   * @returns {Promise<string[]>}
   */
  async smembers(key) {
    if (this._inMemory) {
      const set = this._setStore.get(key);
      return set ? Array.from(set) : [];
    }
    return this._client.smembers(key);
  }

  /**
   * Add a member to a set.
   * @param {string} key
   * @param {string} member
   * @returns {Promise<number>}
   */
  async sadd(key, member) {
    if (this._inMemory) {
      if (!this._setStore.has(key)) {
        this._setStore.set(key, new Set());
      }
      const set = this._setStore.get(key);
      const existed = set.has(member);
      set.add(member);
      return existed ? 0 : 1;
    }
    return this._client.sadd(key, member);
  }

  /**
   * Remove a member from a set.
   * @param {string} key
   * @param {string} member
   * @returns {Promise<number>}
   */
  async srem(key, member) {
    if (this._inMemory) {
      const set = this._setStore.get(key);
      if (set) {
        const deleted = set.delete(member) ? 1 : 0;
        if (set.size === 0) {
          this._setStore.delete(key);
        }
        return deleted;
      }
      return 0;
    }
    return this._client.srem(key, member);
  }

  /**
   * Set the TTL on a key (in-memory: sets a delete timer; Redis: calls expire).
   * @param {string} key
   * @param {number} seconds
   * @returns {Promise<number>}
   */
  async expire(key, seconds) {
    if (this._inMemory) {
      // Only works for _store keys in memory mode, but generally
      // TTL is best applied via set(). This covers hash-like keys
      // for station state.
      if (this._ttlTimers.has(key)) {
        clearTimeout(this._ttlTimers.get(key));
      }
      this._ttlTimers.set(
        key,
        setTimeout(() => {
          this._store.delete(key);
          this._hashStore.delete(key);
          this._ttlTimers.delete(key);
        }, seconds * 1000)
      );
      return 1;
    }
    return this._client.expire(key, seconds);
  }

  /**
   * Check Redis health by executing PING.
   * @returns {Promise<{healthy: boolean, latencyMs: number}>}
   */
  async healthCheck() {
    const start = Date.now();
    if (this._inMemory) {
      return { healthy: true, latencyMs: Date.now() - start };
    }
    try {
      await this._client.ping();
      return { healthy: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start };
    }
  }

  /**
   * Gracefully shut down the Redis connection.
   * @returns {Promise<void>}
   */
  async shutdown() {
    // Clear all in-memory TTL timers
    for (const timer of this._ttlTimers.values()) {
      clearTimeout(timer);
    }
    this._ttlTimers.clear();

    if (this._client) {
      await this._client.quit();
      this._logger.info('Redis connection closed');
      this._client = null;
    }
  }
}

module.exports = { RedisService };
