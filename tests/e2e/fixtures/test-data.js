/**
 * E2E Test Fixtures
 *
 * Shared test data and credentials for Playwright E2E tests.
 * These mirror the seed data created during application bootstrap.
 */

/** Test packer user credentials */
export const PACKER_USER = {
  username: 'packer1',
  password: 'packer123',
  displayName: 'Test Packer',
  workstationId: 'WS-001',
};

/** Test supervisor user credentials */
export const SUPERVISOR_USER = {
  username: 'supervisor1',
  password: 'super123',
  displayName: 'Test Supervisor',
  workstationId: 'WS-SUPER',
};

/** Application URLs */
export const URLS = {
  packer: '/',
  supervisor: '/supervisor/',
  login: '/',
  supervisorLogin: '/supervisor/',
};

/** API endpoints used in network interception */
export const API = {
  login: '/auth/login',
  refresh: '/auth/refresh',
  logout: '/auth/logout',
  users: '/api/users',
  dailySummary: '/api/reports/daily-summary',
  packers: '/api/reports/packers',
  reportIssue: '/report-issue',
  health: '/health',
  healthLive: '/health/live',
  healthReady: '/health/ready',
};

/**
 * External service URLs that need to be stubbed in E2E tests.
 * These are intercepted via Playwright route() to prevent real
 * external calls to Azure, Firebase, and MES services.
 */
export const EXTERNAL_SERVICES = {
  azureAd: 'https://login.microsoftonline.com/**',
  firebaseFcm: 'https://fcm.googleapis.com/**',
  googleOauth: 'https://oauth2.googleapis.com/**',
  mesApi: '**/api/services/**',
  azureAppConfig: 'https://*.azconfig.io/**',
  azureKeyVault: 'https://*.vault.azure.net/**',
};
