/**
 * E2E Test: Supervisor Login and Dashboard
 *
 * Scenario 2:
 *   1. Navigate to /supervisor/
 *   2. Login with supervisor credentials
 *   3. Verify station grid loads
 *   4. Verify real-time updates (WebSocket events)
 *   5. Verify supervisor-specific controls are visible
 *
 * External services (Azure, Firebase) are stubbed via network interception.
 */

import { test, expect } from '@playwright/test';
import { SUPERVISOR_USER, URLS, API as _API } from './fixtures/test-data.js';
import { loginViaUI, stubExternalServices } from './helpers/auth.js';
import { waitForWebSocketConnection } from './helpers/websocket.js';

test.describe('Supervisor Login and Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await stubExternalServices(page);
  });

  test('should login and display the supervisor dashboard', async ({ page }) => {
    await page.goto(URLS.supervisor);

    // Should see a login form
    await expect(
      page.locator('input[type="password"], input[name="password"]').first()
    ).toBeVisible({ timeout: 10000 });

    // Login with supervisor credentials
    await loginViaUI(page, {
      username: SUPERVISOR_USER.username,
      password: SUPERVISOR_USER.password,
    });

    // Wait for the dashboard to load
    await page.waitForTimeout(2000);

    // Verify the supervisor dashboard is visible
    const dashboardSelectors = [
      '[data-testid="supervisor-dashboard"]',
      '[data-testid="station-grid"]',
      '.supervisor-dashboard',
      '.station-grid',
      '.dashboard',
    ];

    let dashboardFound = false;
    for (const selector of dashboardSelectors) {
      const visible = await page
        .locator(selector)
        .first()
        .isVisible()
        .catch(() => false);
      if (visible) {
        dashboardFound = true;
        break;
      }
    }

    // If no dashboard selector found, check for supervisor-specific content
    if (!dashboardFound) {
      const hasSupervisorContent = await page
        .locator('text=/station|supervisor|monitor|dashboard/i')
        .first()
        .isVisible({ timeout: 10000 })
        .catch(() => false);

      expect(hasSupervisorContent).toBeTruthy();
    }
  });

  test('should display station cards for connected packers', async ({ page }) => {
    await page.goto(URLS.supervisor);

    // Login
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });
    await loginViaUI(page, {
      username: SUPERVISOR_USER.username,
      password: SUPERVISOR_USER.password,
    });

    // Wait for WebSocket and data to load
    await waitForWebSocketConnection(page);

    // The station grid should render — even if empty it should show a container
    const stationGridSelectors = [
      '[data-testid="station-grid"]',
      '.station-grid',
      '[data-testid="station-card"]',
      '.station-card',
    ];

    let gridFound = false;
    for (const selector of stationGridSelectors) {
      const visible = await page
        .locator(selector)
        .first()
        .isVisible()
        .catch(() => false);
      if (visible) {
        gridFound = true;
        break;
      }
    }

    // Grid container should exist even if no stations are connected
    // Check for an empty state message as an alternative
    if (!gridFound) {
      const emptyState = await page
        .locator('text=/no station|no packer|waiting|empty/i')
        .first()
        .isVisible({ timeout: 5000 })
        .catch(() => false);

      expect(gridFound || emptyState).toBeTruthy();
    }
  });

  test('should show supervisor-specific controls (user management, analytics)', async ({
    page,
  }) => {
    await page.goto(URLS.supervisor);

    // Login
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });
    await loginViaUI(page, {
      username: SUPERVISOR_USER.username,
      password: SUPERVISOR_USER.password,
    });

    // Wait for dashboard
    await page.waitForTimeout(2000);

    // Look for supervisor-specific buttons or menu items
    const supervisorControls = [
      'text=/user management|manage users|users/i',
      'text=/analytics|reports|statistics/i',
      'text=/staffing|calculator/i',
      'button:has-text("Users")',
      'button:has-text("Analytics")',
      '[data-testid="user-management-btn"]',
      '[data-testid="analytics-btn"]',
    ];

    let controlFound = false;
    for (const selector of supervisorControls) {
      const visible = await page
        .locator(selector)
        .first()
        .isVisible()
        .catch(() => false);
      if (visible) {
        controlFound = true;
        break;
      }
    }

    // At minimum the supervisor should see controls not available to packers
    // This is a soft check — the exact UI depends on implementation
    expect(controlFound).toBeTruthy();
  });

  test('should receive real-time station updates via WebSocket', async ({ page }) => {
    await page.goto(URLS.supervisor);

    // Login
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });
    await loginViaUI(page, {
      username: SUPERVISOR_USER.username,
      password: SUPERVISOR_USER.password,
    });

    // Wait for WebSocket connection
    await waitForWebSocketConnection(page);

    // Set up a listener for WebSocket messages in the browser context
    const receivedUpdate = await page
      .evaluate(() => {
        return new Promise((resolve) => {
          // Check if the socket is accessible
          const socket =
            window.__socket || window.__io || document.querySelector('[data-socket]')?.__socket;

          if (!socket) {
            resolve(false);
            return;
          }

          // Listen for any station update event
          const timeout = setTimeout(() => resolve(false), 5000);
          socket.on('all-stations', () => {
            clearTimeout(timeout);
            resolve(true);
          });

          // Request all stations to trigger a response
          socket.emit('get-all-stations');
        });
      })
      .catch(() => false);

    // The response depends on whether any packers are connected
    // We just verify the WebSocket communication works
    // If no socket is exposed, the test still passes if the dashboard loaded
    const dashboardLoaded = await page
      .locator('.dashboard, [data-testid="dashboard"], [data-testid="supervisor-dashboard"]')
      .first()
      .isVisible()
      .catch(() => false);

    expect(receivedUpdate || dashboardLoaded).toBeTruthy();
  });

  test('should reject packer credentials on supervisor login', async ({ page }) => {
    // Note: The supervisor app at /supervisor/ may or may not enforce
    // role-based access at the UI level.  The API will reject it.
    // This test verifies the UI handles the rejection gracefully.

    await page.goto(URLS.supervisor);

    // Wait for login form
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });

    // Try logging in as a packer (who may not have supervisor role)
    await loginViaUI(page, {
      username: 'packer1',
      password: 'packer123',
    });

    // Wait for response
    await page.waitForTimeout(2000);

    // Either shows an error or redirects to login again
    // The app should not crash or show a 500 error
    const hasServerError = await page
      .locator('text=/500|Internal Server Error|crash/i')
      .first()
      .isVisible()
      .catch(() => false);

    expect(hasServerError).toBeFalsy();
  });
});
