'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { SnapshotRepository } = require('../snapshot.repository');

describe('SnapshotRepository', () => {
  let repo;
  let mockDb;

  const sampleSnapshot = {
    id: 'snap-001',
    session_id: 'sess-001',
    captured_at: '2026-02-20T10:00:00Z',
    items_packed: 50,
    boxes_packed: 5,
    items_per_minute: 3.5,
    status: 'active',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    repo = new SnapshotRepository(mockDb);
  });

  describe('create()', () => {
    it('should insert a snapshot and return it', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSnapshot] });

      const result = await repo.create({
        sessionId: 'sess-001',
        capturedAt: '2026-02-20T10:00:00Z',
        itemsPacked: 50,
        boxesPacked: 5,
        itemsPerMinute: 3.5,
        status: 'active',
      });

      expect(result).toEqual(sampleSnapshot);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.activity_snapshots');
      expect(params[0]).toBe('sess-001');
    });

    it('should default capturedAt to current time', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSnapshot] });

      await repo.create({
        sessionId: 'sess-001',
        itemsPacked: 50,
        boxesPacked: 5,
        itemsPerMinute: 3.5,
      });

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[1]).toBeTruthy(); // capturedAt is set
    });
  });

  describe('findBySession()', () => {
    it('should return snapshots ordered by captured_at ASC', async () => {
      const snapshots = [
        { ...sampleSnapshot, captured_at: '2026-02-20T08:00:00Z' },
        { ...sampleSnapshot, id: 'snap-002', captured_at: '2026-02-20T10:00:00Z' },
      ];
      mockDb.query.mockResolvedValue({ rows: snapshots });

      const result = await repo.findBySession('sess-001');

      expect(result).toHaveLength(2);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('session_id = $1');
      expect(sql).toContain('ORDER BY captured_at ASC');
      expect(params).toEqual(['sess-001']);
    });

    it('should return empty array when no snapshots found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findBySession('nonexistent');

      expect(result).toEqual([]);
    });
  });

  describe('findByDateRange()', () => {
    it('should filter by date range', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSnapshot] });

      const result = await repo.findByDateRange('2026-02-20', '2026-02-21');

      expect(result).toEqual([sampleSnapshot]);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('captured_at >= $1');
      expect(sql).toContain('captured_at < $2');
      expect(params).toEqual(['2026-02-20', '2026-02-21']);
    });
  });

  describe('deleteOlderThan()', () => {
    it('should return count of deleted rows', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 42 });

      const count = await repo.deleteOlderThan(new Date('2026-01-01'));

      expect(count).toBe(42);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('DELETE FROM packer.activity_snapshots');
      expect(sql).toContain('captured_at < $1');
      expect(params[0]).toBe('2026-01-01T00:00:00.000Z');
    });

    it('should return 0 when no rows deleted', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 0 });

      const count = await repo.deleteOlderThan(new Date('2020-01-01'));

      expect(count).toBe(0);
    });
  });

  describe('getLatestBySession()', () => {
    it('should return the latest snapshot', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSnapshot] });

      const result = await repo.getLatestBySession('sess-001');

      expect(result).toEqual(sampleSnapshot);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('ORDER BY captured_at DESC');
      expect(sql).toContain('LIMIT 1');
    });

    it('should return null when no snapshots found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.getLatestBySession('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('uses TABLE_NAMES', () => {
    it('should reference packer.activity_snapshots table', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSnapshot] });

      await repo.create({
        sessionId: 'sess-001',
        itemsPacked: 0,
        boxesPacked: 0,
        itemsPerMinute: 0,
      });

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.activity_snapshots');
    });
  });
});
