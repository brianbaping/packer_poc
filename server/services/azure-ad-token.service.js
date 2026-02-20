'use strict';

/**
 * Azure AD Token Service
 *
 * OAuth 2.0 client credentials token acquisition.
 * Tokens are cached in Redis so they are shared across pods.
 * Retry with exponential backoff on 5xx/network errors.
 */

const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'azure-ad-token' });

const REDIS_KEY = 'azure_ad_token';
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;

class AzureAdTokenService {
  /**
   * @param {Object} options
   * @param {string} options.tenantId
   * @param {string} options.clientId
   * @param {string} options.clientSecret
   * @param {string} options.scope
   * @param {Object} options.redis - RedisService instance
   */
  constructor({ tenantId, clientId, clientSecret, scope, redis }) {
    this._tenantId = tenantId;
    this._clientId = clientId;
    this._clientSecret = clientSecret;
    this._scope = scope;
    this._redis = redis;
  }

  /**
   * Get a valid Azure AD access token.
   * Checks Redis cache first, then fetches from Azure.
   * @returns {Promise<string>}
   */
  async getToken() {
    // Check Redis cache
    if (this._redis) {
      try {
        const cached = await this._redis.get(REDIS_KEY);
        if (cached) {
          return cached;
        }
      } catch (err) {
        log.warn({ err: err.message }, 'Redis cache read failed for Azure AD token');
      }
    }

    // Fetch from Azure with retry
    return this._fetchWithRetry();
  }

  /**
   * Validate whether a JWT token is expired.
   * @param {string} token - JWT token (base64url encoded)
   * @returns {boolean} true if token is still valid
   */
  validateToken(token) {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) {
        return false;
      }
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      return payload.exp && payload.exp > Math.floor(Date.now() / 1000);
    } catch {
      return false;
    }
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * @private
   */
  async _fetchWithRetry() {
    let lastError;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const result = await this._fetchToken();
        return result;
      } catch (err) {
        lastError = err;
        if (attempt < MAX_RETRIES && this._isRetryable(err)) {
          const delay = BASE_DELAY_MS * Math.pow(2, attempt - 1);
          log.warn({ attempt, delay, err: err.message }, 'Azure AD token fetch failed, retrying');
          await this._sleep(delay);
        }
      }
    }

    throw lastError;
  }

  /**
   * @private
   */
  async _fetchToken() {
    const url = `https://login.microsoftonline.com/${this._tenantId}/oauth2/v2.0/token`;
    const body = new URLSearchParams({
      client_id: this._clientId,
      client_secret: this._clientSecret,
      scope: this._scope,
      grant_type: 'client_credentials',
    }).toString();

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      const text = await response.text();
      const err = new Error(`Azure AD token request failed (${response.status}): ${text}`);
      err.statusCode = response.status;
      throw err;
    }

    const data = await response.json();
    const token = data.access_token;
    const expiresIn = data.expires_in; // seconds

    // Cache in Redis (TTL = expires_in - 300s buffer)
    if (this._redis && expiresIn) {
      const ttl = Math.max(expiresIn - 300, 60);
      try {
        await this._redis.set(REDIS_KEY, token, ttl);
      } catch (err) {
        log.warn({ err: err.message }, 'Redis cache write failed for Azure AD token');
      }
    }

    log.info('Azure AD token acquired');
    return token;
  }

  /**
   * @private
   */
  _isRetryable(err) {
    // Retry on 5xx or network errors
    if (err.statusCode && err.statusCode >= 500) {
      return true;
    }
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'ETIMEDOUT') {
      return true;
    }
    if (!err.statusCode) {
      return true;
    } // network error
    return false;
  }

  /**
   * @private
   */
  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = AzureAdTokenService;
