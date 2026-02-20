'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('SessionService', () => {
  let SessionService;
  let mockSessionRepo, mockActivityRepo, mockSnapshotRepo, mockTimeTracking;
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

    SessionService = require('../session.service');

    mockSessionRepo = {
      create: vi.fn().mockResolvedValue({ id: 'session-1', login_time: new Date().toISOString() }),
      findById: vi.fn().mockResolvedValue({
        id: 'session-1',
        login_time: new Date(Date.now() - 3600000).toISOString(),
        items_packed: 10,
        boxes_packed: 2,
      }),
      close: vi.fn().mockResolvedValue(undefined),
      findUnclosed: vi.fn().mockResolvedValue([]),
    };

    mockActivityRepo = {
      createStatusLog: vi.fn().mockResolvedValue(undefined),
      getStatusLogsBySession: vi.fn().mockResolvedValue([
        { status: 'active', logged_at: new Date(Date.now() - 3600000).toISOString() },
      ]),
    };

    mockSnapshotRepo = {
      create: vi.fn().mockResolvedValue({ id: 'snap-1' }),
    };

    mockTimeTracking = {
      calculateTimeBreakdown: vi.fn().mockReturnValue({
        activeMinutes: 60,
        maintenanceMinutes: 0,
        outOfWorkMinutes: 0,
      }),
    };

    service = new SessionService(mockSessionRepo, mockActivityRepo, mockSnapshotRepo, mockTimeTracking);
  });

  describe('startSession()', () => {
    it('creates session and logs initial active status', async () => {
      const session = await service.startSession({
        packerName: 'Alice',
        packerUsername: 'alice',
        stationId: 'ST-01',
      });

      expect(session.id).toBe('session-1');
      expect(mockSessionRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          packerName: 'Alice',
          packerUsername: 'alice',
          stationId: 'ST-01',
        })
      );
      expect(mockActivityRepo.createStatusLog).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'session-1',
          status: 'active',
        })
      );
    });
  });

  describe('closeSession()', () => {
    it('loads status logs, calculates time breakdown, closes session', async () => {
      const result = await service.closeSession('session-1', {
        itemsPacked: 50,
        boxesPacked: 5,
      });

      expect(result).toBe(true);
      expect(mockActivityRepo.getStatusLogsBySession).toHaveBeenCalledWith('session-1');
      expect(mockTimeTracking.calculateTimeBreakdown).toHaveBeenCalled();
      expect(mockSessionRepo.close).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({
          itemsPacked: 50,
          boxesPacked: 5,
          activeMinutes: 60,
        })
      );
    });

    it('saves snapshot on close', async () => {
      await service.closeSession('session-1', { itemsPacked: 10, boxesPacked: 2 });

      expect(mockSnapshotRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'session-1',
          status: 'closed',
        })
      );
    });

    it('returns false when session not found', async () => {
      mockSessionRepo.findById.mockResolvedValue(null);

      const result = await service.closeSession('nonexistent');
      expect(result).toBe(false);
    });

    it('returns false on error and does not throw', async () => {
      mockSessionRepo.findById.mockRejectedValue(new Error('DB error'));

      const result = await service.closeSession('session-1');
      expect(result).toBe(false);
    });
  });

  describe('saveSnapshot()', () => {
    it('delegates to snapshotRepo', async () => {
      await service.saveSnapshot('session-1', {
        itemsPacked: 25,
        boxesPacked: 3,
        itemsPerMinute: 1.5,
        status: 'active',
      });

      expect(mockSnapshotRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'session-1',
          itemsPacked: 25,
          status: 'active',
        })
      );
    });
  });

  describe('closeUnclosedSessions()', () => {
    it('calls closeSession() for each session found by findUnclosed()', async () => {
      mockSessionRepo.findUnclosed.mockResolvedValue([
        { id: 'sess-a', items_packed: 5, boxes_packed: 1 },
        { id: 'sess-b', items_packed: 0, boxes_packed: 0 },
      ]);
      mockSessionRepo.findById
        .mockResolvedValueOnce({
          id: 'sess-a',
          login_time: new Date(Date.now() - 7200000).toISOString(),
        })
        .mockResolvedValueOnce({
          id: 'sess-b',
          login_time: new Date(Date.now() - 3600000).toISOString(),
        });

      const closed = await service.closeUnclosedSessions();
      expect(closed).toBe(2);
      expect(mockSessionRepo.close).toHaveBeenCalledTimes(2);
    });

    it('returns 0 when no unclosed sessions', async () => {
      const closed = await service.closeUnclosedSessions();
      expect(closed).toBe(0);
    });

    it('does not throw on error', async () => {
      mockSessionRepo.findUnclosed.mockRejectedValue(new Error('DB error'));
      const closed = await service.closeUnclosedSessions();
      expect(closed).toBe(0);
    });
  });
});
