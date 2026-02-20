'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { ActivityRepository } = require('../activity.repository');

describe('ActivityRepository', () => {
  let repo;
  let mockDb;

  const sampleActivityLog = {
    id: 'al-001',
    user_id: 'u-001',
    action: 'ITEM_SCANNED',
    data: { itemId: 'ITEM-1' },
    session_id: 'sess-001',
    logged_at: '2026-02-20T10:00:00Z',
  };

  const sampleStatusLog = {
    id: 'sl-001',
    session_id: 'sess-001',
    status: 'active',
    logged_at: '2026-02-20T10:00:00Z',
  };

  const sampleApiLog = {
    id: 'api-001',
    station_id: 'WS-01',
    username: 'packer1',
    endpoint: '/api/services/picklist',
    method: 'GET',
    status_code: 200,
    duration_ms: 150,
    request_payload: null,
    response_payload: null,
    error: null,
    logged_at: '2026-02-20T10:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    repo = new ActivityRepository(mockDb);
  });

  describe('createActivityLog()', () => {
    it('should insert an activity log entry', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleActivityLog] });

      const result = await repo.createActivityLog({
        userId: 'u-001',
        action: 'ITEM_SCANNED',
        data: { itemId: 'ITEM-1' },
        sessionId: 'sess-001',
      });

      expect(result).toEqual(sampleActivityLog);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.activity_logs');
      expect(params[0]).toBe('u-001');
      expect(params[1]).toBe('ITEM_SCANNED');
    });

    it('should handle null optional fields', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleActivityLog] });

      await repo.createActivityLog({ action: 'TEST' });

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[0]).toBeNull(); // userId
      expect(params[2]).toBeNull(); // data
      expect(params[3]).toBeNull(); // sessionId
    });
  });

  describe('createStatusLog()', () => {
    it('should insert a status log with TIMESTAMPTZ', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleStatusLog] });

      const result = await repo.createStatusLog({
        sessionId: 'sess-001',
        status: 'active',
        loggedAt: '2026-02-20T10:00:00Z',
      });

      expect(result).toEqual(sampleStatusLog);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.status_logs');
      expect(params).toEqual(['sess-001', 'active', '2026-02-20T10:00:00Z']);
    });

    it('should default loggedAt to current time', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleStatusLog] });

      await repo.createStatusLog({
        sessionId: 'sess-001',
        status: 'active',
      });

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[2]).toBeTruthy(); // should have a date
    });
  });

  describe('createApiLog()', () => {
    it('should insert an API log entry', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleApiLog] });

      const result = await repo.createApiLog({
        stationId: 'WS-01',
        username: 'packer1',
        endpoint: '/api/services/picklist',
        method: 'GET',
        statusCode: 200,
        durationMs: 150,
      });

      expect(result).toEqual(sampleApiLog);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.api_logs');
    });
  });

  describe('getActivityLogs()', () => {
    it('should return { rows, nextCursor: null } when on last page', async () => {
      mockDb.query.mockResolvedValue({
        rows: [sampleActivityLog],
      });

      const result = await repo.getActivityLogs({ limit: 50 });

      expect(result.rows).toEqual([sampleActivityLog]);
      expect(result.nextCursor).toBeNull();
    });

    it('should return { rows, nextCursor: <uuid> } when more pages exist', async () => {
      // Return limit + 1 items to indicate more pages
      const items = Array.from({ length: 4 }, (_, i) => ({
        ...sampleActivityLog,
        id: `al-${i}`,
      }));
      mockDb.query.mockResolvedValue({ rows: items });

      const result = await repo.getActivityLogs({ limit: 3 });

      expect(result.rows).toHaveLength(3);
      expect(result.nextCursor).toBe('al-2');
    });

    it('should filter by userId', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.getActivityLogs({ userId: 'u-001' });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('user_id = $1');
      expect(params[0]).toBe('u-001');
    });

    it('should filter by sessionId', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.getActivityLogs({ sessionId: 'sess-001' });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('session_id = $1');
      expect(params[0]).toBe('sess-001');
    });

    it('should filter by date range', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.getActivityLogs({
        startDate: '2026-02-20',
        endDate: '2026-02-21',
      });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('logged_at >= $1');
      expect(sql).toContain('logged_at < $2');
      expect(params[0]).toBe('2026-02-20');
      expect(params[1]).toBe('2026-02-21');
    });

    it('should support cursor-based pagination', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.getActivityLogs({ cursor: 'al-cursor' });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('(logged_at, id) <');
      expect(params).toContain('al-cursor');
    });
  });

  describe('getApiLogs()', () => {
    it('should return paginated API logs', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleApiLog] });

      const result = await repo.getApiLogs({ stationId: 'WS-01', limit: 10 });

      expect(result.rows).toEqual([sampleApiLog]);
      expect(result.nextCursor).toBeNull();
    });
  });

  describe('getStatusLogsBySession()', () => {
    it('should return status logs ordered by logged_at ASC', async () => {
      const logs = [
        { ...sampleStatusLog, status: 'active', logged_at: '2026-02-20T08:00:00Z' },
        { ...sampleStatusLog, id: 'sl-002', status: 'maintenance', logged_at: '2026-02-20T10:00:00Z' },
      ];
      mockDb.query.mockResolvedValue({ rows: logs });

      const result = await repo.getStatusLogsBySession('sess-001');

      expect(result).toHaveLength(2);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('ORDER BY logged_at ASC');
    });
  });

  describe('deleteOldPartitions()', () => {
    it('should construct correct DROP TABLE statement for monthly partition naming', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const beforeDate = new Date('2026-02-01');
      const dropped = await repo.deleteOldPartitions('packer.api_logs', beforeDate);

      // Should have called DROP TABLE IF EXISTS for partitions
      const calls = mockDb.query.mock.calls;
      const dropCalls = calls.filter(([sql]) => sql.includes('DROP TABLE'));
      expect(dropCalls.length).toBeGreaterThan(0);

      // Verify naming convention: packer.api_logs_YYYY_MM
      dropCalls.forEach(([sql]) => {
        expect(sql).toMatch(/DROP TABLE IF EXISTS packer\.api_logs_\d{4}_\d{2}/);
      });
    });
  });

  describe('deleteOldStatusLogs()', () => {
    it('should delete in batches and return total count', async () => {
      // First batch: 1000 rows, second batch: 500 rows, third batch: 0 rows
      mockDb.query
        .mockResolvedValueOnce({ rowCount: 1000 })
        .mockResolvedValueOnce({ rowCount: 500 });

      const count = await repo.deleteOldStatusLogs(new Date('2025-01-01'), 1000);

      expect(count).toBe(1500);
      expect(mockDb.query).toHaveBeenCalledTimes(2);
    });

    it('should stop when 0 rows deleted', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 0 });

      const count = await repo.deleteOldStatusLogs(new Date('2025-01-01'));

      expect(count).toBe(0);
      expect(mockDb.query).toHaveBeenCalledTimes(1);
    });
  });

  describe('uses TABLE_NAMES', () => {
    it('should reference packer.activity_logs table', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleActivityLog] });

      await repo.createActivityLog({ action: 'TEST' });

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.activity_logs');
    });

    it('should reference packer.status_logs table', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleStatusLog] });

      await repo.createStatusLog({ sessionId: 's', status: 'active' });

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.status_logs');
    });

    it('should reference packer.api_logs table', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleApiLog] });

      await repo.createApiLog({ endpoint: '/test', method: 'GET' });

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.api_logs');
    });
  });
});
