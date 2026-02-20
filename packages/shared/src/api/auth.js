/**
 * Authentication API functions
 *
 * Handles login, token refresh, and logout against /auth/* endpoints.
 */
import { ENDPOINTS } from './endpoints.js';

/**
 * @param {string} username
 * @param {string} password
 * @param {string} [workstationId]
 * @returns {Promise<{accessToken: string, user: Object}|null>}
 */
export async function login(username, password, workstationId) {
  const body = { username, password };
  if (workstationId) {
    body.workstationId = workstationId;
  }

  const response = await fetch(ENDPOINTS.AUTH_LOGIN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Login failed' }));
    throw new Error(error.message || error.error || 'Invalid credentials');
  }

  return response.json();
}

/**
 * Refresh the access token using the HttpOnly refresh cookie.
 * @returns {Promise<{accessToken: string}>}
 */
export async function refreshToken() {
  const response = await fetch(ENDPOINTS.AUTH_REFRESH, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Token refresh failed');
  }

  return response.json();
}

/**
 * Logout the current session.
 * @returns {Promise<void>}
 */
export async function logout() {
  await fetch(ENDPOINTS.AUTH_LOGOUT, {
    method: 'POST',
    credentials: 'include',
  }).catch(() => {
    // Swallow network errors on logout
  });
}
