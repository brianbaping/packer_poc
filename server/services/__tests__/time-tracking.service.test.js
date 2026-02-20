'use strict';

const { describe, it, expect, beforeEach } = require('vitest');

describe('TimeTrackingService', () => {
  let TimeTrackingService;
  let service;

  beforeEach(() => {
    TimeTrackingService = require('../time-tracking.service');
    service = new TimeTrackingService();
  });

  describe('calculateTimeBreakdown()', () => {
    it('returns zeros for empty logs', () => {
      const result = service.calculateTimeBreakdown([]);
      expect(result).toEqual({
        activeMinutes: 0,
        maintenanceMinutes: 0,
        outOfWorkMinutes: 0,
      });
    });

    it('returns zeros for null/undefined logs', () => {
      expect(service.calculateTimeBreakdown(null)).toEqual({
        activeMinutes: 0,
        maintenanceMinutes: 0,
        outOfWorkMinutes: 0,
      });
      expect(service.calculateTimeBreakdown(undefined)).toEqual({
        activeMinutes: 0,
        maintenanceMinutes: 0,
        outOfWorkMinutes: 0,
      });
    });

    it('calculates correct minutes for a 2-log sequence (active -> maintenance)', () => {
      const logs = [
        { status: 'active', loggedAt: new Date('2026-01-15T08:00:00Z') },
        { status: 'maintenance', loggedAt: new Date('2026-01-15T08:30:00Z') },
      ];
      const endTime = new Date('2026-01-15T09:00:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes).toBe(30);
      expect(result.maintenanceMinutes).toBe(30);
      expect(result.outOfWorkMinutes).toBe(0);
    });

    it('handles single-log entry (all time in that status until end)', () => {
      const logs = [
        { status: 'active', loggedAt: new Date('2026-01-15T08:00:00Z') },
      ];
      const endTime = new Date('2026-01-15T10:00:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes).toBe(120);
      expect(result.maintenanceMinutes).toBe(0);
      expect(result.outOfWorkMinutes).toBe(0);
    });

    it('handles multiple transitions correctly', () => {
      const logs = [
        { status: 'active', loggedAt: new Date('2026-01-15T08:00:00Z') },
        { status: 'maintenance', loggedAt: new Date('2026-01-15T08:30:00Z') },
        { status: 'active', loggedAt: new Date('2026-01-15T08:45:00Z') },
        { status: 'out-of-work', loggedAt: new Date('2026-01-15T09:45:00Z') },
        { status: 'active', loggedAt: new Date('2026-01-15T10:00:00Z') },
      ];
      const endTime = new Date('2026-01-15T10:30:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      // active: 30 + 60 + 30 = 120
      expect(result.activeMinutes).toBe(120);
      // maintenance: 15
      expect(result.maintenanceMinutes).toBe(15);
      // out-of-work: 15
      expect(result.outOfWorkMinutes).toBe(15);
    });

    it('handles timezone-offset timestamps correctly (string ISO)', () => {
      const logs = [
        { status: 'active', loggedAt: '2026-01-15T08:00:00+05:00' },
        { status: 'maintenance', loggedAt: '2026-01-15T08:30:00+05:00' },
      ];
      const endTime = '2026-01-15T09:00:00+05:00';

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes).toBe(30);
      expect(result.maintenanceMinutes).toBe(30);
    });

    it('handles logs spanning midnight', () => {
      const logs = [
        { status: 'active', loggedAt: new Date('2026-01-15T23:30:00Z') },
        { status: 'maintenance', loggedAt: new Date('2026-01-16T00:30:00Z') },
      ];
      const endTime = new Date('2026-01-16T01:00:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes).toBe(60); // 23:30 to 00:30
      expect(result.maintenanceMinutes).toBe(30); // 00:30 to 01:00
    });

    it('handles needs-work status as out-of-work', () => {
      const logs = [
        { status: 'needs-work', loggedAt: new Date('2026-01-15T08:00:00Z') },
      ];
      const endTime = new Date('2026-01-15T08:15:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.outOfWorkMinutes).toBe(15);
    });

    it('rounds to 2 decimal places for NUMERIC(10,2) compatibility', () => {
      const logs = [
        { status: 'active', loggedAt: new Date('2026-01-15T08:00:00Z') },
      ];
      // 7 seconds = 0.116666... minutes -> should round to 0.12
      const endTime = new Date('2026-01-15T08:00:07Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes.toString().split('.')[1]?.length || 0).toBeLessThanOrEqual(2);
    });

    it('supports logged_at field name (DB snake_case)', () => {
      const logs = [
        { status: 'active', logged_at: new Date('2026-01-15T08:00:00Z') },
        { status: 'maintenance', logged_at: new Date('2026-01-15T08:30:00Z') },
      ];
      const endTime = new Date('2026-01-15T09:00:00Z');

      const result = service.calculateTimeBreakdown(logs, endTime);
      expect(result.activeMinutes).toBe(30);
      expect(result.maintenanceMinutes).toBe(30);
    });
  });
});
