'use strict';

const { TABLE_NAMES } = require('../database/schema-registry');

const CACHE_TTL = 300; // 5 minutes in seconds
const CACHE_PREFIX_ID = 'user:';
const CACHE_PREFIX_USERNAME = 'user:username:';

/**
 * UserRepository — CRUD operations for packer.users table.
 * Uses Redis cache-aside pattern for findById and findByUsername.
 * All methods return plain JS objects.
 */
class UserRepository {
  /**
   * @param {import('../database/db').DatabaseService} db
   * @param {import('../database/redis').RedisService} redis
   */
  constructor(db, redis) {
    this._db = db;
    this._redis = redis;
  }

  /**
   * Find a user by ID. Checks Redis cache first.
   * @param {string} id - UUID
   * @returns {Promise<object|null>}
   */
  async findById(id) {
    // Try cache first
    const cached = await this._redis.get(`${CACHE_PREFIX_ID}${id}`);
    if (cached) {
      return JSON.parse(cached);
    }

    const { rows } = await this._db.query(
      `SELECT id, username, password_hash, display_name, workstation_id, roles, is_active, created_at, updated_at
       FROM ${TABLE_NAMES.USERS}
       WHERE id = $1`,
      [id]
    );

    if (rows.length === 0) {
      return null;
    }

    const user = rows[0];
    // Cache the result
    await this._redis.set(`${CACHE_PREFIX_ID}${id}`, JSON.stringify(user), CACHE_TTL);
    return user;
  }

  /**
   * Find a user by username. Checks Redis cache first.
   * @param {string} username
   * @returns {Promise<object|null>}
   */
  async findByUsername(username) {
    // Try cache first
    const cached = await this._redis.get(`${CACHE_PREFIX_USERNAME}${username}`);
    if (cached) {
      return JSON.parse(cached);
    }

    const { rows } = await this._db.query(
      `SELECT id, username, password_hash, display_name, workstation_id, roles, is_active, created_at, updated_at
       FROM ${TABLE_NAMES.USERS}
       WHERE username = $1`,
      [username]
    );

    if (rows.length === 0) {
      return null;
    }

    const user = rows[0];
    // Cache the result
    await this._redis.set(`${CACHE_PREFIX_USERNAME}${username}`, JSON.stringify(user), CACHE_TTL);
    return user;
  }

  /**
   * Find all users, optionally filtered by role and/or active status.
   * @param {object} [filters]
   * @param {string} [filters.role] - Filter by role
   * @param {boolean} [filters.isActive] - Filter by active status
   * @returns {Promise<object[]>}
   */
  async findAll(filters = {}) {
    let sql = `SELECT id, username, display_name, workstation_id, roles, is_active, created_at, updated_at
               FROM ${TABLE_NAMES.USERS}`;
    const params = [];
    const conditions = [];

    if (filters.role) {
      params.push(filters.role);
      conditions.push(`$${params.length} = ANY(roles)`);
    }

    if (filters.isActive !== undefined) {
      params.push(filters.isActive);
      conditions.push(`is_active = $${params.length}`);
    }

    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    sql += ' ORDER BY username ASC';

    const { rows } = await this._db.query(sql, params);
    return rows;
  }

  /**
   * Create a new user.
   * @param {object} data
   * @param {string} data.username
   * @param {string} data.passwordHash
   * @param {string} [data.displayName]
   * @param {string} [data.workstationId]
   * @param {string[]} [data.roles]
   * @returns {Promise<object>}
   */
  async create(data) {
    const { username, passwordHash, displayName, workstationId, roles = [] } = data;

    const { rows } = await this._db.query(
      `INSERT INTO ${TABLE_NAMES.USERS} (username, password_hash, display_name, workstation_id, roles)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, password_hash, display_name, workstation_id, roles, is_active, created_at, updated_at`,
      [username, passwordHash, displayName || null, workstationId || null, roles]
    );

    const user = rows[0];

    // Invalidate any cached data for this username
    await this._invalidateCache(null, username);

    return user;
  }

  /**
   * Update a user by ID.
   * @param {string} id - UUID
   * @param {object} fields - Fields to update
   * @returns {Promise<object|null>}
   */
  async update(id, fields) {
    const setClauses = [];
    const params = [];
    let paramIndex = 1;

    const allowedFields = {
      username: 'username',
      password_hash: 'password_hash',
      passwordHash: 'password_hash',
      display_name: 'display_name',
      displayName: 'display_name',
      workstation_id: 'workstation_id',
      workstationId: 'workstation_id',
      roles: 'roles',
      is_active: 'is_active',
      isActive: 'is_active',
    };

    for (const [key, value] of Object.entries(fields)) {
      const column = allowedFields[key];
      if (column) {
        setClauses.push(`${column} = $${paramIndex}`);
        params.push(value);
        paramIndex++;
      }
    }

    if (setClauses.length === 0) {
      return this.findById(id);
    }

    // Always update updated_at
    setClauses.push(`updated_at = NOW()`);

    params.push(id);
    const { rows } = await this._db.query(
      `UPDATE ${TABLE_NAMES.USERS}
       SET ${setClauses.join(', ')}
       WHERE id = $${paramIndex}
       RETURNING id, username, password_hash, display_name, workstation_id, roles, is_active, created_at, updated_at`,
      params
    );

    if (rows.length === 0) {
      return null;
    }

    const user = rows[0];

    // Invalidate cache for this user
    await this._invalidateCache(id, user.username);

    return user;
  }

  /**
   * Soft-delete a user by setting is_active = false.
   * @param {string} id - UUID
   * @returns {Promise<object|null>}
   */
  async softDelete(id) {
    const { rows } = await this._db.query(
      `UPDATE ${TABLE_NAMES.USERS}
       SET is_active = false, updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, password_hash, display_name, workstation_id, roles, is_active, created_at, updated_at`,
      [id]
    );

    if (rows.length === 0) {
      return null;
    }

    const user = rows[0];

    // Invalidate cache
    await this._invalidateCache(id, user.username);

    return user;
  }

  /**
   * Find users by role using PostgreSQL array containment.
   * @param {string} role - e.g. 'packer', 'supervisor', 'admin'
   * @returns {Promise<object[]>}
   */
  async findByRole(role) {
    const { rows } = await this._db.query(
      `SELECT id, username, display_name, workstation_id, roles, is_active, created_at, updated_at
       FROM ${TABLE_NAMES.USERS}
       WHERE $1 = ANY(roles) AND is_active = true
       ORDER BY username ASC`,
      [role]
    );

    return rows;
  }

  /**
   * Invalidate cached user entries.
   * @param {string|null} id
   * @param {string|null} username
   * @private
   */
  async _invalidateCache(id, username) {
    try {
      if (id) {
        await this._redis.del(`${CACHE_PREFIX_ID}${id}`);
      }
      if (username) {
        await this._redis.del(`${CACHE_PREFIX_USERNAME}${username}`);
      }
    } catch (err) {
      // Cache invalidation failure should not break operations
    }
  }
}

module.exports = { UserRepository };
