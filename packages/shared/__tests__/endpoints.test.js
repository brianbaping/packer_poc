/**
 * Tests for API endpoint constants
 */
import { describe, it, expect } from 'vitest';
import { ENDPOINTS } from '../src/api/endpoints.js';

describe('ENDPOINTS', () => {
  it('should be a frozen object', () => {
    expect(Object.isFrozen(ENDPOINTS)).toBe(true);
  });

  it('should have auth endpoints', () => {
    expect(ENDPOINTS.AUTH_LOGIN).toBe('/auth/login');
    expect(ENDPOINTS.AUTH_REFRESH).toBe('/auth/refresh');
    expect(ENDPOINTS.AUTH_LOGOUT).toBe('/auth/logout');
  });

  it('should have user endpoints', () => {
    expect(ENDPOINTS.USERS).toBe('/api/users');
    expect(typeof ENDPOINTS.USER_BY_ID).toBe('function');
    expect(ENDPOINTS.USER_BY_ID(42)).toBe('/api/users/42');
  });

  it('should have report endpoints', () => {
    expect(ENDPOINTS.REPORTS_DAILY_SUMMARY).toBe('/api/reports/daily-summary');
    expect(ENDPOINTS.REPORTS_PACKER_HISTORY).toBe('/api/reports/packer-history');
  });

  it('should have health endpoints', () => {
    expect(ENDPOINTS.HEALTH).toBe('/health');
    expect(ENDPOINTS.HEALTH_READY).toBe('/health/ready');
    expect(ENDPOINTS.HEALTH_LIVE).toBe('/health/live');
  });

  it('should have error reporting endpoint', () => {
    expect(ENDPOINTS.REPORT_ISSUE).toBe('/report-issue');
  });
});
