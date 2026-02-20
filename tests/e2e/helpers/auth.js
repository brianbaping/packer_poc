/**
 * E2E Authentication Helpers
 *
 * Provides utilities for logging in users via the UI or by directly
 * injecting auth tokens, and for stubbing external services.
 */

import { EXTERNAL_SERVICES } from '../fixtures/test-data.js';

/**
 * Logs in a user through the UI login form.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ username: string, password: string }} credentials
 */
export async function loginViaUI(page, { username, password }) {
  // Wait for the login form to be visible
  await page.waitForSelector('input[name="username"], input[type="text"]', {
    timeout: 10000,
  });

  // Fill credentials
  const usernameInput = page
    .locator('input[name="username"], input[placeholder*="username" i], input[type="text"]')
    .first();
  const passwordInput = page
    .locator('input[name="password"], input[placeholder*="password" i], input[type="password"]')
    .first();

  await usernameInput.fill(username);
  await passwordInput.fill(password);

  // Submit the form
  const submitButton = page
    .locator(
      'button[type="submit"], button:has-text("Login"), button:has-text("Sign In"), button:has-text("Log In")'
    )
    .first();
  await submitButton.click();
}

/**
 * Injects an access token into localStorage/sessionStorage so that
 * the application treats the user as authenticated without requiring
 * a real login flow.  Useful when the login UI is not the focus of
 * the test.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} accessToken - JWT access token
 * @param {object} user - User object with id, username, roles
 */
export async function injectAuthToken(page, accessToken, user) {
  await page.evaluate(
    ({ token, userData }) => {
      localStorage.setItem('accessToken', token);
      localStorage.setItem('user', JSON.stringify(userData));
      sessionStorage.setItem('accessToken', token);
      sessionStorage.setItem('user', JSON.stringify(userData));
    },
    { token: accessToken, userData: user }
  );
}

/**
 * Fetches a real access token by calling the login API endpoint.
 * Useful for injecting a valid token without going through the UI.
 *
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {{ username: string, password: string, workstationId?: string }} credentials
 * @returns {Promise<{ accessToken: string, user: object }>}
 */
export async function getAuthToken(request, credentials) {
  const response = await request.post('/auth/login', {
    data: credentials,
  });

  if (response.status() !== 200) {
    throw new Error(`Login failed with status ${response.status()}: ${await response.text()}`);
  }

  const body = await response.json();
  return {
    accessToken: body.accessToken,
    user: body.user,
  };
}

/**
 * Stubs all external service calls via Playwright route interception.
 * Prevents tests from making real HTTP requests to Azure, Firebase,
 * and MES services.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function stubExternalServices(page) {
  // Stub Azure AD token endpoint
  await page.route(EXTERNAL_SERVICES.azureAd, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'stub-azure-ad-token',
        token_type: 'Bearer',
        expires_in: 3600,
      }),
    });
  });

  // Stub Firebase FCM
  await page.route(EXTERNAL_SERVICES.firebaseFcm, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ name: 'projects/test/messages/stub' }),
    });
  });

  // Stub Google OAuth token exchange
  await page.route(EXTERNAL_SERVICES.googleOauth, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'stub-google-oauth-token',
        token_type: 'Bearer',
        expires_in: 3600,
      }),
    });
  });

  // Stub Azure App Configuration
  await page.route(EXTERNAL_SERVICES.azureAppConfig, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    });
  });

  // Stub Azure Key Vault
  await page.route(EXTERNAL_SERVICES.azureKeyVault, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ value: 'stub-secret-value' }),
    });
  });
}

/**
 * Stubs the MES API proxy responses for packer app tests.
 *
 * @param {import('@playwright/test').Page} page
 * @param {object} [responseData] - Custom response body for MES API calls
 */
export async function stubMesApi(page, responseData = null) {
  await page.route(EXTERNAL_SERVICES.mesApi, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        responseData || {
          items: [],
          status: 'ok',
        }
      ),
    });
  });
}
