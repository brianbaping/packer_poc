'use strict';

/**
 * Authentication Service
 *
 * Handles login (bcrypt), JWT access/refresh tokens, token refresh with
 * rotation, logout with Redis JTI denylist, and access token verification.
 */

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { createChildLogger } = require('../observability/logger');
const { AUDIT_EVENT_TYPES } = require('./security-audit.service');

const log = createChildLogger({ module: 'auth' });

const BCRYPT_COST = 12;
const ACCESS_TOKEN_TTL = '15m';
const _REFRESH_TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const REFRESH_TOKEN_TTL_SECONDS = 8 * 60 * 60;

class AuthService {
  /**
   * @param {Object} opts
   * @param {Object} opts.userRepo - UserRepository
   * @param {Object} opts.db - DatabaseService (for refresh_tokens table)
   * @param {Object} opts.redis - RedisService (for JTI denylist)
   * @param {Object} opts.auditService - SecurityAuditService
   * @param {Object} opts.config - ConfigurationService
   */
  constructor({ userRepo, db, redis, auditService, config }) {
    this._userRepo = userRepo;
    this._db = db;
    this._redis = redis;
    this._auditService = auditService;
    this._jwtSecret = config.get('JWT_SECRET', 'dev-jwt-secret');
    this._jwtRefreshSecret = config.get('JWT_REFRESH_SECRET', 'dev-jwt-refresh-secret');
  }

  /**
   * Authenticate user and issue token pair.
   *
   * @param {Object} opts
   * @param {string} opts.username
   * @param {string} opts.password
   * @param {string} [opts.workstationId]
   * @param {string} [opts.ipAddress]
   * @returns {Promise<{accessToken: string, refreshToken: string, user: Object}|null>}
   */
  async login({ username, password, workstationId, ipAddress }) {
    const user = await this._userRepo.findByUsername(username);

    if (!user || !user.is_active) {
      this._auditService.log({
        eventType: AUDIT_EVENT_TYPES.LOGIN_FAILURE,
        username,
        ipAddress,
        details: { reason: 'User not found or inactive' },
      });
      return null;
    }

    // Async bcrypt compare (not compareSync)
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      this._auditService.log({
        eventType: AUDIT_EVENT_TYPES.LOGIN_FAILURE,
        userId: user.id,
        username,
        ipAddress,
        details: { reason: 'Invalid password' },
      });
      return null;
    }

    const jti = uuidv4();
    const accessToken = this._signAccessToken(user, workstationId, jti);
    const refreshToken = this._signRefreshToken(user, workstationId);

    // Store refresh token hash
    const refreshHash = await bcrypt.hash(refreshToken, BCRYPT_COST);
    await this._db.query(
      `INSERT INTO packer.refresh_tokens (user_id, token_hash, workstation_id, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '8 hours')`,
      [user.id, refreshHash, workstationId || null]
    );

    this._auditService.log({
      eventType: AUDIT_EVENT_TYPES.LOGIN_SUCCESS,
      userId: user.id,
      username,
      ipAddress,
      details: { workstationId },
    });

    log.info({ userId: user.id, username }, 'User logged in');

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        roles: user.roles,
        workstationId: workstationId || user.workstation_id,
      },
    };
  }

  /**
   * Refresh access token using a valid refresh token.
   * Rotates the refresh token (old deleted, new issued).
   *
   * @param {string} refreshToken
   * @returns {Promise<{accessToken: string, refreshToken: string}|null>}
   */
  async refresh(refreshToken) {
    try {
      const decoded = jwt.verify(refreshToken, this._jwtRefreshSecret);

      // Find matching refresh token in DB
      const result = await this._db.query(
        `SELECT id, user_id, token_hash, workstation_id, expires_at
         FROM packer.refresh_tokens
         WHERE user_id = $1 AND expires_at > NOW()`,
        [decoded.sub]
      );

      let matchedRow = null;
      for (const row of result.rows) {
        const match = await bcrypt.compare(refreshToken, row.token_hash);
        if (match) {
          matchedRow = row;
          break;
        }
      }

      if (!matchedRow) {
        return null;
      }

      const user = await this._userRepo.findById(decoded.sub);
      if (!user || !user.is_active) {
        return null;
      }

      // Delete old refresh token
      await this._db.query('DELETE FROM packer.refresh_tokens WHERE id = $1', [matchedRow.id]);

      // Issue new token pair
      const jti = uuidv4();
      const newAccessToken = this._signAccessToken(user, matchedRow.workstation_id, jti);
      const newRefreshToken = this._signRefreshToken(user, matchedRow.workstation_id);

      // Store new refresh token hash
      const newHash = await bcrypt.hash(newRefreshToken, BCRYPT_COST);
      await this._db.query(
        `INSERT INTO packer.refresh_tokens (user_id, token_hash, workstation_id, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '8 hours')`,
        [user.id, newHash, matchedRow.workstation_id]
      );

      this._auditService.log({
        eventType: AUDIT_EVENT_TYPES.TOKEN_REFRESH,
        userId: user.id,
        username: user.username,
      });

      return { accessToken: newAccessToken, refreshToken: newRefreshToken };
    } catch (err) {
      log.warn({ err: err.message }, 'Token refresh failed');
      return null;
    }
  }

  /**
   * Logout: delete refresh token and denylist the access token JTI.
   *
   * @param {string} refreshToken
   * @param {string} [accessToken] - Current access token to denylist its JTI
   */
  async logout(refreshToken, accessToken) {
    try {
      if (refreshToken) {
        const decoded = jwt.verify(refreshToken, this._jwtRefreshSecret, {
          ignoreExpiration: true,
        });
        // Delete all refresh tokens for this user
        const result = await this._db.query(
          'SELECT id, token_hash FROM packer.refresh_tokens WHERE user_id = $1',
          [decoded.sub]
        );
        for (const row of result.rows) {
          const match = await bcrypt.compare(refreshToken, row.token_hash);
          if (match) {
            await this._db.query('DELETE FROM packer.refresh_tokens WHERE id = $1', [row.id]);
            break;
          }
        }

        this._auditService.log({
          eventType: AUDIT_EVENT_TYPES.LOGOUT,
          userId: decoded.sub,
          username: decoded.username,
        });
      }

      // Denylist the access token JTI
      if (accessToken) {
        try {
          const decoded = jwt.verify(accessToken, this._jwtSecret, { ignoreExpiration: true });
          if (decoded.jti) {
            // TTL = remaining access token lifetime (max 15 min)
            const ttl = decoded.exp
              ? Math.max(decoded.exp - Math.floor(Date.now() / 1000), 0)
              : 900;
            await this._redis.set(`denylist:${decoded.jti}`, '1', ttl > 0 ? ttl : 900);
          }
        } catch {
          // Ignore errors parsing access token during logout
        }
      }
    } catch (err) {
      log.warn({ err: err.message }, 'Logout error');
    }
  }

  /**
   * Verify an access token.
   *
   * @param {string} token
   * @returns {Promise<Object>} Decoded token payload
   * @throws {Error} If token is invalid, expired, or denylisted
   */
  async verifyAccessToken(token) {
    const decoded = jwt.verify(token, this._jwtSecret);

    // Check JTI denylist
    if (decoded.jti) {
      const denied = await this._redis.get(`denylist:${decoded.jti}`);
      if (denied) {
        throw new Error('Token has been revoked');
      }
    }

    return decoded;
  }

  /**
   * Hash a password with bcrypt.
   * @param {string} password
   * @returns {Promise<string>}
   */
  static async hashPassword(password) {
    return bcrypt.hash(password, BCRYPT_COST);
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  _signAccessToken(user, workstationId, jti) {
    return jwt.sign(
      {
        sub: user.id,
        username: user.username,
        roles: user.roles,
        workstationId: workstationId || user.workstation_id,
        jti,
      },
      this._jwtSecret,
      { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_TTL }
    );
  }

  _signRefreshToken(user, workstationId) {
    return jwt.sign(
      {
        sub: user.id,
        username: user.username,
        workstationId,
        type: 'refresh',
      },
      this._jwtRefreshSecret,
      { expiresIn: REFRESH_TOKEN_TTL_SECONDS }
    );
  }
}

module.exports = AuthService;
