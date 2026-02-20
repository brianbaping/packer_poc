'use strict';

/**
 * FCM Token Service
 *
 * Generates OAuth 2.0 JWT tokens for Firebase Cloud Messaging.
 * Caches tokens for 55 minutes (tokens are valid for 1 hour).
 * Uses RS256 JWT signing and exchanges for access tokens via HTTP POST.
 */

const jwt = require('jsonwebtoken');
const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'fcm-token-service' });

const TOKEN_CACHE_TTL_MS = 55 * 60 * 1000; // 55 minutes
const TOKEN_EXCHANGE_URL = 'https://oauth2.googleapis.com/token';
const FIREBASE_MESSAGING_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_AUDIENCE = 'https://oauth2.googleapis.com/token';

class FcmTokenService {
  /**
   * @param {Object} config
   * @param {string} config.projectId - FCM project ID
   * @param {string} config.privateKey - RS256 private key (PEM)
   * @param {string} config.clientEmail - Service account email
   */
  constructor(config) {
    this._projectId = config.projectId;
    this._privateKey = config.privateKey;
    this._clientEmail = config.clientEmail;
    this._cachedToken = null;
    this._tokenExpiry = 0;
  }

  /**
   * Get a valid access token (cached or refreshed).
   * @returns {Promise<string>} OAuth 2.0 access token
   */
  async getAccessToken() {
    if (this._cachedToken && Date.now() < this._tokenExpiry) {
      return this._cachedToken;
    }

    const signedJwt = this._createSignedJwt();
    const accessToken = await this._exchangeJwtForToken(signedJwt);

    this._cachedToken = accessToken;
    this._tokenExpiry = Date.now() + TOKEN_CACHE_TTL_MS;

    log.info('FCM access token refreshed');
    return accessToken;
  }

  /**
   * Get the FCM project ID.
   * @returns {string}
   */
  get projectId() {
    return this._projectId;
  }

  /**
   * Clear the cached token.
   */
  clearCache() {
    this._cachedToken = null;
    this._tokenExpiry = 0;
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * Create a signed JWT using RS256.
   * @returns {string} signed JWT
   * @private
   */
  _createSignedJwt() {
    const now = Math.floor(Date.now() / 1000);

    const payload = {
      iss: this._clientEmail,
      scope: FIREBASE_MESSAGING_SCOPE,
      aud: TOKEN_AUDIENCE,
      iat: now,
      exp: now + 3600, // 1 hour
    };

    return jwt.sign(payload, this._privateKey, { algorithm: 'RS256' });
  }

  /**
   * Exchange the signed JWT for an OAuth 2.0 access token.
   * @param {string} signedJwt
   * @returns {Promise<string>} access token
   * @private
   */
  async _exchangeJwtForToken(signedJwt) {
    const body = `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${signedJwt}`;

    const response = await fetch(TOKEN_EXCHANGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`FCM token exchange failed (${response.status}): ${text}`);
    }

    const data = await response.json();
    return data.access_token;
  }
}

module.exports = FcmTokenService;
