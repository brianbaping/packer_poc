'use strict';

/**
 * Schema Registry
 * Centralized table name constants for all packer schema tables.
 * All repository classes MUST use these constants instead of hardcoded strings.
 * @type {Readonly<Record<string, string>>}
 */
const TABLE_NAMES = Object.freeze({
  USERS: 'packer.users',
  WORK_SESSIONS: 'packer.work_sessions',
  ACTIVITY_SNAPSHOTS: 'packer.activity_snapshots',
  STATUS_LOGS: 'packer.status_logs',
  API_LOGS: 'packer.api_logs',
  ACTIVITY_LOGS: 'packer.activity_logs',
  USER_SETTINGS: 'packer.user_settings',
  REFRESH_TOKENS: 'packer.refresh_tokens',
  SECURITY_AUDIT_LOG: 'packer.security_audit_log',
  ERROR_REPORTS: 'packer.error_reports',
});

module.exports = { TABLE_NAMES };
