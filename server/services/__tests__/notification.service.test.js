'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('NotificationService', () => {
  let NotificationService, notifyItemScanned, notifyBoxClosed, notifyStatusChange, notifySessionEvent, notifyErrorReport;
  let mockFcmTokenService;
  let mockActivityRepo;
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

    ({
      NotificationService,
      notifyItemScanned,
      notifyBoxClosed,
      notifyStatusChange,
      notifySessionEvent,
      notifyErrorReport,
    } = require('../notification.service'));

    mockFcmTokenService = {
      getAccessToken: vi.fn().mockResolvedValue('mock-access-token'),
      projectId: 'test-project-id',
    };

    mockActivityRepo = {
      createActivityLog: vi.fn().mockResolvedValue(undefined),
    };

    service = new NotificationService(mockFcmTokenService, mockActivityRepo);

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ name: 'projects/test/messages/123' }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete global.fetch;
  });

  describe('sendToTopic()', () => {
    it('calls FCM HTTP v1 API with correct Authorization header', async () => {
      await service.sendToTopic('test-topic', { key: 'value' });

      expect(global.fetch).toHaveBeenCalledWith(
        `https://fcm.googleapis.com/v1/projects/test-project-id/messages:send`,
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer mock-access-token',
          }),
        })
      );
    });

    it('returns true on success', async () => {
      const result = await service.sendToTopic('test-topic', { data: 'test' });
      expect(result).toBe(true);
    });
  });

  describe('sendToToken()', () => {
    it('sends to device token', async () => {
      await service.sendToToken('device-token-123', { key: 'val' });

      const call = global.fetch.mock.calls[0];
      const body = JSON.parse(call[1].body);
      expect(body.message.token).toBe('device-token-123');
    });
  });

  describe('retry and dead letter', () => {
    it('retries with backoff on 5xx and writes dead letter after 3 failures', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: vi.fn().mockResolvedValue('Internal Server Error'),
      });

      // Stub sleep to avoid real delays
      service._sleep = vi.fn().mockResolvedValue(undefined);

      const result = await service.sendToTopic('topic', { data: 'fail' });

      expect(result).toBe(false);
      expect(global.fetch).toHaveBeenCalledTimes(3);
      expect(mockActivityRepo.createActivityLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'FCM_DEAD_LETTER',
        })
      );
    });

    it('does not retry on 4xx errors', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: vi.fn().mockResolvedValue('Bad Request'),
      });

      service._sleep = vi.fn().mockResolvedValue(undefined);

      const result = await service.sendToTopic('topic', { data: 'bad' });
      expect(result).toBe(false);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('backoff sleeps: 1s, 2s between attempts', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: vi.fn().mockResolvedValue('Service Unavailable'),
      });

      service._sleep = vi.fn().mockResolvedValue(undefined);

      await service.sendToTopic('topic', { data: 'retry' });

      expect(service._sleep).toHaveBeenCalledWith(1000);
      expect(service._sleep).toHaveBeenCalledWith(2000);
    });
  });

  describe('template functions', () => {
    it('notifyItemScanned produces a data-only payload (no notification field)', () => {
      const payload = notifyItemScanned({
        packerName: 'Alice',
        itemId: 'ITEM-001',
        stationId: 'ST-01',
      });

      expect(payload.type).toBe('ITEM_SCANNED');
      expect(payload.title).toBe('Item Scanned');
      expect(payload.notification).toBeUndefined();
    });

    it('notifyBoxClosed contains box and item info', () => {
      const payload = notifyBoxClosed({
        packerName: 'Bob',
        boxId: 'BOX-1',
        itemCount: 10,
        stationId: 'ST-02',
      });

      expect(payload.type).toBe('BOX_CLOSED');
      expect(payload.itemCount).toBe(10);
    });

    it('notifyStatusChange contains from/to status', () => {
      const payload = notifyStatusChange({
        stationId: 'ST-01',
        username: 'alice',
        fromStatus: 'active',
        toStatus: 'maintenance',
      });

      expect(payload.fromStatus).toBe('active');
      expect(payload.toStatus).toBe('maintenance');
    });

    it('notifySessionEvent contains event type', () => {
      const payload = notifySessionEvent({
        stationId: 'ST-01',
        username: 'alice',
        eventType: 'login',
      });

      expect(payload.eventType).toBe('login');
    });

    it('notifyErrorReport contains error message', () => {
      const payload = notifyErrorReport({
        stationId: 'ST-01',
        username: 'alice',
        errorMessage: 'Something went wrong',
      });

      expect(payload.errorMessage).toBe('Something went wrong');
    });
  });
});
