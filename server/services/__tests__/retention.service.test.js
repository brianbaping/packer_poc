'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');

// Mock node-cron
vi.mock('node-cron', () => ({
  schedule: vi.fn().mockReturnValue({ stop: vi.fn() }),
}));

const cron = require('node-cron');
const { RetentionService } = require('../retention.service');

describe('RetentionService', () => {
  let service;
  let mockActivityRepo;
  let mockSnapshotRepo;
  let mockDb;
  let mockLogger;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-02-20T10:00:00Z'));

    mockActivityRepo = {
      deleteOldPartitions: vi.fn().mockResolvedValue([]),
      deleteOldStatusLogs: vi.fn().mockResolvedValue(0),
    };

    mockSnapshotRepo = {
      deleteOlderThan: vi.fn().mockResolvedValue(0),
    };

    mockDb = {
      query: vi.fn().mockResolvedValue({ rowCount: 0 }),
    };

    mockLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };

    service = new RetentionService(mockActivityRepo, mockSnapshotRepo, mockDb, mockLogger);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('schedule()', () => {
    it('should register a cron job at 2am UTC', () => {
      service.schedule();

      expect(cron.schedule).toHaveBeenCalledWith(
        '0 2 * * *',
        expect.any(Function),
        { timezone: 'UTC' }
      );
    });

    it('should log that retention is scheduled', () => {
      service.schedule();

      expect(mockLogger.info).toHaveBeenCalledWith(
        'Data retention scheduled at 2am UTC daily'
      );
    });

    it('should trigger runRetention when cron fires', async () => {
      service.schedule();

      // Get the callback passed to cron.schedule
      const callback = cron.schedule.mock.calls[0][1];

      // Call it to simulate cron trigger
      await callback();

      // Verify retention tasks were called
      expect(mockActivityRepo.deleteOldPartitions).toHaveBeenCalled();
      expect(mockSnapshotRepo.deleteOlderThan).toHaveBeenCalled();
    });
  });

  describe('stop()', () => {
    it('should stop the cron job', () => {
      service.schedule();
      const mockStop = cron.schedule.mock.results[0].value.stop;

      service.stop();

      expect(mockStop).toHaveBeenCalled();
    });
  });

  describe('dropOldApiLogPartitions()', () => {
    it('should call deleteOldPartitions with a date 90 days in the past', async () => {
      mockActivityRepo.deleteOldPartitions.mockResolvedValue(['packer.api_logs_2025_11']);

      await service.dropOldApiLogPartitions();

      const [tableName, cutoff] = mockActivityRepo.deleteOldPartitions.mock.calls[0];
      expect(tableName).toBe('packer.api_logs');

      // 90 days before 2026-02-20 is approximately 2025-11-22
      const expectedCutoff = new Date('2026-02-20T10:00:00Z');
      expectedCutoff.setDate(expectedCutoff.getDate() - 90);
      expect(cutoff.getTime()).toBe(expectedCutoff.getTime());
    });

    it('should log the count of dropped partitions', async () => {
      mockActivityRepo.deleteOldPartitions.mockResolvedValue([
        'packer.api_logs_2025_10',
        'packer.api_logs_2025_11',
      ]);

      await service.dropOldApiLogPartitions();

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ count: 2 }),
        'Dropped old api_logs partitions'
      );
    });

    it('should log error on failure without throwing', async () => {
      mockActivityRepo.deleteOldPartitions.mockRejectedValue(new Error('DB error'));

      await service.dropOldApiLogPartitions(); // Should not throw

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) }),
        'Failed to drop old api_logs partitions'
      );
    });
  });

  describe('dropOldActivityLogPartitions()', () => {
    it('should drop activity_logs partitions older than 90 days', async () => {
      mockActivityRepo.deleteOldPartitions.mockResolvedValue([]);

      await service.dropOldActivityLogPartitions();

      const [tableName] = mockActivityRepo.deleteOldPartitions.mock.calls[0];
      expect(tableName).toBe('packer.activity_logs');
    });
  });

  describe('cleanOldSnapshots()', () => {
    it('should delete snapshots older than 90 days', async () => {
      mockSnapshotRepo.deleteOlderThan.mockResolvedValue(150);

      await service.cleanOldSnapshots();

      const [cutoff] = mockSnapshotRepo.deleteOlderThan.mock.calls[0];
      const expectedCutoff = new Date('2026-02-20T10:00:00Z');
      expectedCutoff.setDate(expectedCutoff.getDate() - 90);
      expect(cutoff.getTime()).toBe(expectedCutoff.getTime());

      expect(mockLogger.info).toHaveBeenCalledWith(
        { count: 150 },
        'Cleaned old activity snapshots'
      );
    });
  });

  describe('cleanOldStatusLogs()', () => {
    it('should delete in batches of 1000', async () => {
      mockActivityRepo.deleteOldStatusLogs.mockResolvedValue(5000);

      await service.cleanOldStatusLogs();

      const [cutoff, batchSize] = mockActivityRepo.deleteOldStatusLogs.mock.calls[0];
      expect(batchSize).toBe(1000);

      // 1 year before 2026-02-20
      const expectedCutoff = new Date('2026-02-20T10:00:00Z');
      expectedCutoff.setFullYear(expectedCutoff.getFullYear() - 1);
      expect(cutoff.getTime()).toBe(expectedCutoff.getTime());
    });

    it('should log the count of deleted rows', async () => {
      mockActivityRepo.deleteOldStatusLogs.mockResolvedValue(3500);

      await service.cleanOldStatusLogs();

      expect(mockLogger.info).toHaveBeenCalledWith(
        { count: 3500 },
        'Cleaned old status logs'
      );
    });
  });

  describe('cleanOldWorkSessions()', () => {
    it('should delete closed sessions older than 1 year', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 25 });

      await service.cleanOldWorkSessions();

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('DELETE FROM packer.work_sessions');
      expect(sql).toContain('login_time < $1');
      expect(sql).toContain('logout_time IS NOT NULL');

      // Verify the date is approximately 1 year ago
      const cutoffDate = new Date(params[0]);
      const oneYearAgo = new Date('2025-02-20T10:00:00Z');
      expect(Math.abs(cutoffDate.getTime() - oneYearAgo.getTime())).toBeLessThan(1000);

      expect(mockLogger.info).toHaveBeenCalledWith(
        { count: 25 },
        'Cleaned old work sessions'
      );
    });
  });

  describe('cleanOldSecurityAuditLogs()', () => {
    it('should delete audit logs older than 90 days', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 100 });

      await service.cleanOldSecurityAuditLogs();

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('DELETE FROM packer.security_audit_log');
      expect(sql).toContain('occurred_at < $1');

      expect(mockLogger.info).toHaveBeenCalledWith(
        { count: 100 },
        'Cleaned old security audit logs'
      );
    });
  });

  describe('runRetention()', () => {
    it('should run all retention tasks in sequence', async () => {
      mockActivityRepo.deleteOldPartitions.mockResolvedValue([]);
      mockActivityRepo.deleteOldStatusLogs.mockResolvedValue(0);
      mockSnapshotRepo.deleteOlderThan.mockResolvedValue(0);
      mockDb.query.mockResolvedValue({ rowCount: 0 });

      await service.runRetention();

      // All cleanup methods should have been called
      // deleteOldPartitions called twice (api_logs and activity_logs)
      expect(mockActivityRepo.deleteOldPartitions).toHaveBeenCalledTimes(2);
      expect(mockSnapshotRepo.deleteOlderThan).toHaveBeenCalledTimes(1);
      expect(mockActivityRepo.deleteOldStatusLogs).toHaveBeenCalledTimes(1);
      // db.query called for work_sessions and security_audit_log
      expect(mockDb.query).toHaveBeenCalledTimes(2);
    });
  });

  describe('all operations log counts', () => {
    it('should log counts for every cleanup operation', async () => {
      mockActivityRepo.deleteOldPartitions
        .mockResolvedValueOnce(['p1', 'p2'])
        .mockResolvedValueOnce(['p3']);
      mockSnapshotRepo.deleteOlderThan.mockResolvedValue(50);
      mockActivityRepo.deleteOldStatusLogs.mockResolvedValue(1000);
      mockDb.query
        .mockResolvedValueOnce({ rowCount: 10 })
        .mockResolvedValueOnce({ rowCount: 30 });

      await service.runRetention();

      // Check that info was called with count for each operation
      const infoCalls = mockLogger.info.mock.calls;
      const countLogs = infoCalls.filter(([arg]) => arg && typeof arg === 'object' && 'count' in arg);
      expect(countLogs.length).toBe(6); // 2 partitions + 1 snapshot + 1 status + 1 sessions + 1 audit
    });
  });
});
