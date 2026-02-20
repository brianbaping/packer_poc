'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { SessionRepository } = require('../session.repository');

describe('SessionRepository', () => {
  let repo;
  let mockDb;

  const sampleSession = {
    id: 'sess-001',
    packer_name: 'Packer One',
    packer_username: 'packer1',
    station_id: 'WS-01',
    login_time: '2026-02-20T08:00:00Z',
    logout_time: null,
    items_packed: 0,
    boxes_packed: 0,
    active_minutes: 0,
    maintenance_minutes: 0,
    out_of_work_minutes: 0,
    user_id: 'u-001',
    created_at: '2026-02-20T08:00:00Z',
    updated_at: '2026-02-20T08:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    repo = new SessionRepository(mockDb);
  });

  describe('create()', () => {
    it('should insert a new session', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.create({
        packerName: 'Packer One',
        packerUsername: 'packer1',
        stationId: 'WS-01',
        userId: 'u-001',
      });

      expect(result).toEqual(sampleSession);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.work_sessions');
      expect(params[0]).toBe('Packer One');
      expect(params[1]).toBe('packer1');
      expect(params[2]).toBe('WS-01');
    });

    it('should use current time when loginTime not provided', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      await repo.create({
        packerName: 'Packer One',
        packerUsername: 'packer1',
        stationId: 'WS-01',
      });

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[3]).toBeTruthy(); // loginTime should be set
    });
  });

  describe('close()', () => {
    it('should update all time breakdown columns atomically', async () => {
      const closedSession = {
        ...sampleSession,
        logout_time: '2026-02-20T16:00:00Z',
        items_packed: 100,
        boxes_packed: 10,
        active_minutes: 420,
        maintenance_minutes: 30,
        out_of_work_minutes: 30,
      };
      mockDb.query.mockResolvedValue({ rows: [closedSession] });

      const result = await repo.close('sess-001', {
        logoutTime: '2026-02-20T16:00:00Z',
        itemsPacked: 100,
        boxesPacked: 10,
        activeMinutes: 420,
        maintenanceMinutes: 30,
        outOfWorkMinutes: 30,
      });

      expect(result.logout_time).toBe('2026-02-20T16:00:00Z');
      expect(result.items_packed).toBe(100);
      expect(result.active_minutes).toBe(420);

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('logout_time = $1');
      expect(sql).toContain('items_packed = $2');
      expect(sql).toContain('boxes_packed = $3');
      expect(sql).toContain('active_minutes = $4');
      expect(sql).toContain('maintenance_minutes = $5');
      expect(sql).toContain('out_of_work_minutes = $6');
      expect(sql).toContain('updated_at = NOW()');
      expect(params).toEqual([
        '2026-02-20T16:00:00Z', 100, 10, 420, 30, 30, 'sess-001',
      ]);
    });

    it('should return null when session not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.close('nonexistent', {
        logoutTime: new Date().toISOString(),
        itemsPacked: 0,
        boxesPacked: 0,
        activeMinutes: 0,
        maintenanceMinutes: 0,
        outOfWorkMinutes: 0,
      });

      expect(result).toBeNull();
    });
  });

  describe('findById()', () => {
    it('should return session when found', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findById('sess-001');

      expect(result).toEqual(sampleSession);
    });

    it('should return null when not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findById('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('findOpenByStation()', () => {
    it('should find open session for station', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findOpenByStation('WS-01');

      expect(result).toEqual(sampleSession);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('logout_time IS NULL');
    });

    it('should return null when no open session', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findOpenByStation('WS-01');

      expect(result).toBeNull();
    });
  });

  describe('findOpenByUsername()', () => {
    it('should find open session for username', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findOpenByUsername('packer1');

      expect(result).toEqual(sampleSession);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer_username = $1');
      expect(sql).toContain('logout_time IS NULL');
    });
  });

  describe('findByDateRange()', () => {
    it('should query by date range', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findByDateRange('2026-02-20', '2026-02-21');

      expect(result).toEqual([sampleSession]);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('login_time >= $1');
      expect(sql).toContain('login_time < $2');
      expect(params).toEqual(['2026-02-20', '2026-02-21']);
    });

    it('should filter by packerUsername', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findByDateRange('2026-02-20', '2026-02-21', {
        packerUsername: 'packer1',
      });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer_username = $3');
      expect(params).toEqual(['2026-02-20', '2026-02-21', 'packer1']);
    });

    it('should filter by stationId', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findByDateRange('2026-02-20', '2026-02-21', {
        stationId: 'WS-01',
      });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('station_id = $3');
      expect(params).toEqual(['2026-02-20', '2026-02-21', 'WS-01']);
    });

    it('should accept ISO date strings for TIMESTAMPTZ comparison', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findByDateRange(
        '2026-02-20T00:00:00Z',
        '2026-02-21T00:00:00Z'
      );

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[0]).toBe('2026-02-20T00:00:00Z');
      expect(params[1]).toBe('2026-02-21T00:00:00Z');
    });
  });

  describe('findUnclosed()', () => {
    it('should return only sessions where logout_time IS NULL', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findUnclosed();

      expect(result).toEqual([sampleSession]);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('logout_time IS NULL');
    });

    it('should return empty array when all sessions are closed', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findUnclosed();

      expect(result).toEqual([]);
    });
  });

  describe('getTodayStats()', () => {
    it('should use CURRENT_DATE for today boundary', async () => {
      const stats = {
        sessions_count: 2,
        total_items_packed: 150,
        total_boxes_packed: 15,
        total_active_minutes: '360.00',
        total_maintenance_minutes: '30.00',
        total_out_of_work_minutes: '10.00',
      };
      mockDb.query.mockResolvedValue({ rows: [stats] });

      const result = await repo.getTodayStats('packer1');

      expect(result).toEqual(stats);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('CURRENT_DATE');
      expect(params).toEqual(['packer1']);
    });
  });

  describe('findRecentByPacker()', () => {
    it('should return limited recent sessions', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleSession] });

      const result = await repo.findRecentByPacker('packer1', 5);

      expect(result).toEqual([sampleSession]);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('LIMIT $2');
      expect(params).toEqual(['packer1', 5]);
    });

    it('should default to 10 limit', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findRecentByPacker('packer1');

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[1]).toBe(10);
    });
  });

  describe('uses TABLE_NAMES', () => {
    it('should reference packer.work_sessions table', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findById('test');

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.work_sessions');
    });
  });
});
