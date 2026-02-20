/**
 * Playwright E2E Test Configuration
 *
 * Runs the full application via webServer config, then executes
 * browser-based tests against both packer and supervisor apps.
 *
 * - Chromium only (per spec)
 * - Screenshot on failure
 * - Video on retry
 * - External services (Azure, Firebase) stubbed via network interception
 */

import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.js',

  /* Maximum time one test can run */
  timeout: 60000,

  /* Maximum time the entire suite can run */
  globalTimeout: 300000, // 5 minutes

  /* Run tests sequentially for stability */
  fullyParallel: false,
  workers: 1,

  /* Fail the build on CI if you accidentally left test.only in the source code */
  forbidOnly: !!process.env.CI,

  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,

  /* Reporter */
  reporter: process.env.CI
    ? [['html', { open: 'never' }], ['list']]
    : [['list']],

  /* Shared settings for all projects */
  use: {
    /* Base URL matches the webServer */
    baseURL: 'http://localhost:3002',

    /* Collect trace when retrying the failed test */
    trace: 'on-first-retry',

    /* Screenshot on failure */
    screenshot: 'only-on-failure',

    /* Video on retry */
    video: 'on-first-retry',

    /* Default navigation timeout */
    navigationTimeout: 15000,

    /* Default action timeout */
    actionTimeout: 10000,
  },

  /* Chromium only per specification */
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],

  /* Start the application server before running tests */
  webServer: {
    command: 'node server/server.js',
    url: 'http://localhost:3002/health/live',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
    env: {
      NODE_ENV: 'test',
      PORT: '3002',
      LOG_LEVEL: 'silent',
      CORS_ALLOWED_ORIGINS: 'http://localhost:3002',
      JWT_SECRET: 'e2e-test-jwt-secret-key-at-least-32-characters-long',
      JWT_REFRESH_SECRET: 'e2e-test-refresh-secret-key-at-least-32-chars',
      JWT_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '8h',
      FCM_PROJECT_ID: 'test-project',
      FCM_CLIENT_EMAIL: 'test@test.iam.gserviceaccount.com',
      FCM_PRIVATE_KEY: 'test-private-key',
    },
  },

  /* Output directory for test artifacts */
  outputDir: 'test-results/e2e',
});
