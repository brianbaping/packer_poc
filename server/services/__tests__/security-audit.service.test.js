'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('SecurityAuditService', () => {
  let SecurityAuditService;
  let AUDIT_EVENT_TYPES;
  let mockDb;
  let service;

  beforeEach(() => {
    vi.resetModules();
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));

    ({ SecurityAuditService, AUDIT_EVENT_TYPES } = require('../security-audit.service'));

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    service = new SecurityAuditService(mockDb);
  });

  describe('AUDIT_EVENT_TYPES', () => {
    it('exports all expected event type constants', () => {
      expect(AUDIT_EVENT_TYPES.LOGIN_SUCCESS).toBe('LOGIN_SUCCESS');
      expect(AUDIT_EVENT_TYPES.LOGIN_FAILURE).toBe('LOGIN_FAILURE');
      expect(AUDIT_EVENT_TYPES.LOGOUT).toBe('LOGOUT');
      expect(AUDIT_EVENT_TYPES.TOKEN_REFRESH).toBe('TOKEN_REFRESH');
      expect(AUDIT_EVENT_TYPES.AUTH_DENIED).toBe('AUTH_DENIED');
      expect(AUDIT_EVENT_TYPES.RATE_LIMIT_HIT).toBe('RATE_LIMIT_HIT');
      expect(AUDIT_EVENT_TYPES.USER_CREATED).toBe('USER_CREATED');
      expect(AUDIT_EVENT_TYPES.USER_UPDATED).toBe('USER_UPDATED');
      expect(AUDIT_EVENT_TYPES.USER_DELETED).toBe('USER_DELETED');
      expect(AUDIT_EVENT_TYPES.WEBSOCKET_AUTH).toBe('WEBSOCKET_AUTH');
      expect(AUDIT_EVENT_TYPES.WEBSOCKET_AUTH_FAILED).toBe('WEBSOCKET_AUTH_FAILED');
    });

    it('event types object is frozen', () => {
      expect(Object.isFrozen(AUDIT_EVENT_TYPES)).toBe(true);
    });
  });

  describe('log()', () => {
    it('inserts a record to security_audit_log with all provided fields', async () => {
      service.log({
        eventType: AUDIT_EVENT_TYPES.LOGIN_SUCCESS,
        userId: 'user-123',
        username: 'testuser',
        ipAddress: '192.168.1.1',
        details: { action: 'login' },
      });

      // Allow fire-and-forget promise to resolve
      await new Promise((r) => setTimeout(r, 10));

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO packer.security_audit_log'),
        [
          AUDIT_EVENT_TYPES.LOGIN_SUCCESS,
          'user-123',
          'testuser',
          '192.168.1.1',
          JSON.stringify({ action: 'login' }),
        ]
      );
    });

    it('does not propagate exceptions (caught internally)', async () => {
      mockDb.query.mockRejectedValue(new Error('DB connection lost'));

      // Should not throw
      expect(() => {
        service.log({
          eventType: AUDIT_EVENT_TYPES.LOGIN_FAILURE,
          username: 'baduser',
        });
      }).not.toThrow();

      // Allow promise to settle
      await new Promise((r) => setTimeout(r, 10));
    });

    it('handles null optional fields', async () => {
      service.log({ eventType: AUDIT_EVENT_TYPES.RATE_LIMIT_HIT });

      await new Promise((r) => setTimeout(r, 10));

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT'),
        [AUDIT_EVENT_TYPES.RATE_LIMIT_HIT, null, null, null, null]
      );
    });
  });

  describe('getAuditLogs()', () => {
    it('returns paginated results ordered by occurred_at DESC', async () => {
      const mockRows = [
        { id: '1', event_type: 'LOGIN_SUCCESS', occurred_at: '2026-01-01' },
      ];
      mockDb.query
        .mockResolvedValueOnce({ rows: [{ total: 1 }] })
        .mockResolvedValueOnce({ rows: mockRows });

      const result = await service.getAuditLogs({ eventType: 'LOGIN_SUCCESS' });

      expect(result.total).toBe(1);
      expect(result.rows).toEqual(mockRows);
      expect(mockDb.query).toHaveBeenCalledTimes(2);
      // Second call should have ORDER BY occurred_at DESC
      expect(mockDb.query.mock.calls[1][0]).toContain('ORDER BY occurred_at DESC');
    });

    it('applies all filters when provided', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [{ total: 0 }] }).mockResolvedValueOnce({ rows: [] });

      await service.getAuditLogs({
        eventType: 'LOGIN_FAILURE',
        userId: 'u1',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        limit: 10,
        offset: 5,
      });

      const countCall = mockDb.query.mock.calls[0];
      expect(countCall[0]).toContain('event_type = $1');
      expect(countCall[0]).toContain('user_id = $2');
      expect(countCall[0]).toContain('occurred_at >= $3');
      expect(countCall[0]).toContain('occurred_at <= $4');
    });

    it('defaults to limit 50 offset 0', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [{ total: 0 }] }).mockResolvedValueOnce({ rows: [] });

      await service.getAuditLogs();

      const dataCall = mockDb.query.mock.calls[1];
      // params should end with [50, 0]
      const params = dataCall[1];
      expect(params[params.length - 2]).toBe(50);
      expect(params[params.length - 1]).toBe(0);
    });
  });
});
