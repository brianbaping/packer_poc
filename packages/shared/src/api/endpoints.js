/**
 * API Endpoint Constants
 *
 * Centralized definitions of all REST API paths used by frontend apps.
 */

export const ENDPOINTS = Object.freeze({
  // Auth
  AUTH_LOGIN: '/auth/login',
  AUTH_REFRESH: '/auth/refresh',
  AUTH_LOGOUT: '/auth/logout',

  // Users
  USERS: '/api/users',
  USER_BY_ID: (userId) => `/api/users/${userId}`,

  // Reports
  REPORTS_DAILY_SUMMARY: '/api/reports/daily-summary',
  REPORTS_PACKER_HISTORY: '/api/reports/packer-history',
  REPORTS_PACKERS: '/api/reports/packers',
  REPORTS_DATE_RANGE: '/api/reports/date-range-summary',

  // Logs
  LOGS_API: '/api/logs/api',
  LOGS_ACTIVITY: '/api/logs/activity',

  // Error reporting
  REPORT_ISSUE: '/report-issue',

  // Audit
  AUDIT_LOGS: '/api/audit-logs',

  // MES proxy
  MES_SERVICES: '/api/services',

  // Health
  HEALTH: '/health',
  HEALTH_READY: '/health/ready',
  HEALTH_LIVE: '/health/live',
});
