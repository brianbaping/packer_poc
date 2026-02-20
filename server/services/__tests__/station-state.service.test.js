vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('StationStateService', () => {
  let StationStateService;
  let service;
  let mockRedis;

  const sampleState = {
    stationId: 'ST-01',
    username: 'alice',
    displayName: 'Alice',
    status: 'active',
    itemsPacked: 10,
    boxesPacked: 2,
    itemsPerMinute: 1.5,
    needsHelp: false,
    helpMessage: '',
    hasMessage: false,
    message: '',
  };

  beforeEach(() => {
    vi.resetModules();
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));

    StationStateService = require('../station-state.service');
  });

  describe('Redis-backed path', () => {
    beforeEach(() => {
      mockRedis = {
        isInMemoryMode: false,
        hset: vi.fn().mockResolvedValue('OK'),
        hgetall: vi.fn().mockResolvedValue({}),
        del: vi.fn().mockResolvedValue(1),
        sadd: vi.fn().mockResolvedValue(1),
        srem: vi.fn().mockResolvedValue(1),
        smembers: vi.fn().mockResolvedValue([]),
        expire: vi.fn().mockResolvedValue(1),
      };

      service = new StationStateService(mockRedis);
    });

    it('set() stores stationId in stations:active Redis Set', async () => {
      await service.set('ST-01', sampleState);

      expect(mockRedis.sadd).toHaveBeenCalledWith('stations:active', 'ST-01');
    });

    it('set() applies 24h TTL to station Hash key', async () => {
      await service.set('ST-01', sampleState);

      expect(mockRedis.expire).toHaveBeenCalledWith('station:ST-01', 86400);
    });

    it('get() returns null for unknown stationId', async () => {
      mockRedis.hgetall.mockResolvedValue({});

      const result = await service.get('NONEXISTENT');
      expect(result).toBeNull();
    });

    it('get() returns parsed station state from Redis', async () => {
      mockRedis.hgetall.mockResolvedValue({
        stationId: 'ST-01',
        username: 'alice',
        status: 'active',
        itemsPacked: '10',
        boxesPacked: '2',
        itemsPerMinute: '1.5',
        needsHelp: '0',
        hasMessage: '0',
      });

      const result = await service.get('ST-01');
      expect(result.itemsPacked).toBe(10);
      expect(result.needsHelp).toBe(false);
      expect(result.username).toBe('alice');
    });

    it('getAll() returns array of all active station state objects', async () => {
      mockRedis.smembers.mockResolvedValue(['ST-01', 'ST-02']);
      mockRedis.hgetall
        .mockResolvedValueOnce({
          stationId: 'ST-01',
          username: 'alice',
          itemsPacked: '5',
          boxesPacked: '1',
          itemsPerMinute: '1',
          needsHelp: '0',
          hasMessage: '0',
        })
        .mockResolvedValueOnce({
          stationId: 'ST-02',
          username: 'bob',
          itemsPacked: '3',
          boxesPacked: '0',
          itemsPerMinute: '0.5',
          needsHelp: '1',
          hasMessage: '0',
        });

      const result = await service.getAll();
      expect(result).toHaveLength(2);
      expect(result[0].stationId).toBe('ST-01');
      expect(result[1].needsHelp).toBe(true);
    });

    it('delete() removes station from both Hash and Set', async () => {
      await service.delete('ST-01');

      expect(mockRedis.del).toHaveBeenCalledWith('station:ST-01');
      expect(mockRedis.srem).toHaveBeenCalledWith('stations:active', 'ST-01');
    });

    it('findByUsername() returns the station for a given username', async () => {
      mockRedis.smembers.mockResolvedValue(['ST-01']);
      mockRedis.hgetall.mockResolvedValue({
        stationId: 'ST-01',
        username: 'alice',
        itemsPacked: '5',
        boxesPacked: '1',
        itemsPerMinute: '1',
        needsHelp: '0',
        hasMessage: '0',
      });

      const result = await service.findByUsername('alice');
      expect(result).not.toBeNull();
      expect(result.username).toBe('alice');
    });

    it('findByUsername() returns null when not found', async () => {
      mockRedis.smembers.mockResolvedValue(['ST-01']);
      mockRedis.hgetall.mockResolvedValue({
        stationId: 'ST-01',
        username: 'alice',
        itemsPacked: '0',
        boxesPacked: '0',
        itemsPerMinute: '0',
        needsHelp: '0',
        hasMessage: '0',
      });

      const result = await service.findByUsername('bob');
      expect(result).toBeNull();
    });
  });

  describe('In-memory fallback path', () => {
    beforeEach(() => {
      // No redis or redis is in fallback mode
      service = new StationStateService({ isInMemoryMode: true });
    });

    it('falls back to in-memory Map when Redis is unavailable', async () => {
      await service.set('ST-01', sampleState);
      const result = await service.get('ST-01');

      expect(result).not.toBeNull();
      expect(result.username).toBe('alice');
    });

    it('getAll() returns all in-memory stations', async () => {
      await service.set('ST-01', { ...sampleState, stationId: 'ST-01' });
      await service.set('ST-02', { ...sampleState, stationId: 'ST-02', username: 'bob' });

      const all = await service.getAll();
      expect(all).toHaveLength(2);
    });

    it('delete() removes from in-memory Map', async () => {
      await service.set('ST-01', sampleState);
      await service.delete('ST-01');
      const result = await service.get('ST-01');

      expect(result).toBeNull();
    });

    it('get() returns null for unknown station', async () => {
      const result = await service.get('NONEXISTENT');
      expect(result).toBeNull();
    });

    it('works with null redis', async () => {
      const svc = new StationStateService(null);
      await svc.set('ST-01', sampleState);
      const result = await svc.get('ST-01');
      expect(result).not.toBeNull();
    });
  });
});
