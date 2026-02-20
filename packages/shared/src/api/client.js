/**
 * loggedFetch — Enhanced fetch wrapper
 *
 * Features:
 * - Auth token injection (Bearer header)
 * - 30s AbortController timeout
 * - Retry on 5xx / network errors (max 2 retries, 1s backoff)
 * - 401 auto-refresh (calls refreshAccessToken then retries once)
 * - Performance logging to POST /api/logs/api
 */
import { ENDPOINTS } from './endpoints.js';

/** @type {string|null} */
let _accessToken = null;

/** @type {(() => Promise<string>)|null} */
let _refreshFn = null;

/**
 * Configure the token store used by loggedFetch.
 * @param {{ getToken: () => string|null, setToken: (t: string) => void, refreshFn: () => Promise<string> }} config
 */
export function configureAuth(config) {
  if (config.getToken) {
    Object.defineProperty(module_state, 'getToken', { value: config.getToken, writable: true });
  }
  if (config.setToken) {
    Object.defineProperty(module_state, 'setToken', { value: config.setToken, writable: true });
  }
  if (config.refreshFn) {
    _refreshFn = config.refreshFn;
  }
}

const module_state = {
  getToken: () => _accessToken,
  setToken: (t) => {
    _accessToken = t;
  },
};

export function setAccessToken(token) {
  _accessToken = token;
  if (module_state.setToken) {
    module_state.setToken(token);
  }
}

export function getAccessToken() {
  return module_state.getToken ? module_state.getToken() : _accessToken;
}

export function setRefreshFunction(fn) {
  _refreshFn = fn;
}

/**
 * Sleep helper for retry backoff.
 * @param {number} ms
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {string} url
 * @param {RequestInit & { timeout?: number }} [options]
 * @param {{ stationId?: string, username?: string, sessionId?: string, enableLogging?: boolean }} [context]
 * @returns {Promise<Response>}
 */
export async function loggedFetch(url, options = {}, context = {}) {
  const MAX_RETRIES = 2;
  const BACKOFF_MS = 1000;
  const TIMEOUT_MS = options.timeout || 30000;
  const startTime = performance.now();

  let lastError = null;
  let response = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    // Create AbortController with timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      // Build headers with auth token
      const headers = { ...options.headers };
      const token = getAccessToken();
      if (token && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
        credentials: 'include',
      });

      clearTimeout(timeoutId);

      // On 401, try to refresh token and retry once
      if (response.status === 401 && _refreshFn && attempt === 0) {
        try {
          const newToken = await _refreshFn();
          setAccessToken(newToken);
          // Retry the original request immediately (do not count as retry)
          continue;
        } catch {
          // Refresh failed, return the 401 response
          break;
        }
      }

      // On 5xx, retry with backoff
      if (response.status >= 500 && attempt < MAX_RETRIES) {
        await sleep(BACKOFF_MS * (attempt + 1));
        continue;
      }

      // Success or non-retryable error
      break;
    } catch (err) {
      clearTimeout(timeoutId);
      lastError = err;

      // Network errors — retry with backoff
      if (attempt < MAX_RETRIES) {
        await sleep(BACKOFF_MS * (attempt + 1));
        continue;
      }
    }
  }

  const endTime = performance.now();
  const durationMs = Math.round(endTime - startTime);

  // Fire-and-forget performance logging
  if (context.enableLogging && !url.includes(ENDPOINTS.LOGS_API)) {
    const logPayload = {
      stationId: context.stationId || '',
      username: context.username || '',
      endpoint: url,
      method: options.method || 'GET',
      statusCode: response ? response.status : null,
      durationMs,
    };

    fetch(ENDPOINTS.LOGS_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getAccessToken() ? { Authorization: `Bearer ${getAccessToken()}` } : {}),
      },
      credentials: 'include',
      body: JSON.stringify(logPayload),
    }).catch(() => {
      // Swallow logging errors
    });
  }

  if (!response && lastError) {
    throw lastError;
  }

  return response;
}
