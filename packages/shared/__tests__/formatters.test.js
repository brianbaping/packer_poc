/**
 * Tests for shared formatters
 */
import { describe, it, expect } from 'vitest';
import {
  formatDateTime,
  formatDuration,
  formatItemsPerMinute,
  formatStatus,
} from '../src/utils/formatters.js';

describe('formatDateTime', () => {
  it('should format a valid ISO date string', () => {
    const result = formatDateTime('2024-06-15T14:30:00Z');
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
    // Should contain date parts
    expect(result).toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  it('should format a Date object', () => {
    const date = new Date(2024, 5, 15, 14, 30, 0);
    const result = formatDateTime(date);
    expect(result).toBeTruthy();
    expect(result).toContain('06/15/2024');
  });

  it('should return empty string for null/undefined', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime(undefined)).toBe('');
    expect(formatDateTime('')).toBe('');
  });

  it('should return empty string for invalid dates', () => {
    expect(formatDateTime('not-a-date')).toBe('');
  });
});

describe('formatDuration', () => {
  it('should format minutes under 60 as Xm', () => {
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(0)).toBe('0m');
  });

  it('should format minutes over 60 as Xh Ym', () => {
    expect(formatDuration(90)).toBe('1h 30m');
    expect(formatDuration(125)).toBe('2h 5m');
  });

  it('should return 0m for invalid input', () => {
    expect(formatDuration(null)).toBe('0m');
    expect(formatDuration(undefined)).toBe('0m');
    expect(formatDuration(NaN)).toBe('0m');
    expect(formatDuration(-5)).toBe('0m');
  });
});

describe('formatItemsPerMinute', () => {
  it('should format a number to 2 decimal places', () => {
    expect(formatItemsPerMinute(1.2567)).toBe('1.26');
    expect(formatItemsPerMinute(0)).toBe('0.00');
    expect(formatItemsPerMinute(3)).toBe('3.00');
  });

  it('should return 0.00 for invalid input', () => {
    expect(formatItemsPerMinute(null)).toBe('0.00');
    expect(formatItemsPerMinute(undefined)).toBe('0.00');
    expect(formatItemsPerMinute(NaN)).toBe('0.00');
  });
});

describe('formatStatus', () => {
  it('should format known statuses', () => {
    expect(formatStatus('active')).toBe('Active');
    expect(formatStatus('maintenance')).toBe('Maintenance');
    expect(formatStatus('out-of-work')).toBe('Out of Work');
    expect(formatStatus('out_of_work')).toBe('Out of Work');
    expect(formatStatus('offline')).toBe('Offline');
    expect(formatStatus('idle')).toBe('Idle');
  });

  it('should capitalize unknown statuses', () => {
    expect(formatStatus('custom')).toBe('Custom');
  });

  it('should return Unknown for falsy input', () => {
    expect(formatStatus('')).toBe('Unknown');
    expect(formatStatus(null)).toBe('Unknown');
    expect(formatStatus(undefined)).toBe('Unknown');
  });
});
