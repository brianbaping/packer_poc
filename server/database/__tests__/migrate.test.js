'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

// Mock node-pg-migrate
vi.mock('node-pg-migrate', () => ({
  default: vi.fn().mockResolvedValue(undefined),
}));

describe('runMigrations', () => {
  let runMigrations;
  let mockMigrate;
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const migrateMod = await import('node-pg-migrate');
    mockMigrate = migrateMod.default;
    mockMigrate.mockResolvedValue(undefined);

    // Re-require to get fresh module
    vi.resetModules();
    vi.mock('node-pg-migrate', () => ({
      default: mockMigrate,
    }));
    const mod = require('../migrate');
    runMigrations = mod.runMigrations;
  });

  it('should call node-pg-migrate with correct parameters', async () => {
    await runMigrations('postgresql://localhost/test', mockLogger);

    expect(mockMigrate).toHaveBeenCalledWith(
      expect.objectContaining({
        databaseUrl: 'postgresql://localhost/test',
        migrationsTable: 'pgmigrations',
        direction: 'up',
        count: Infinity,
      })
    );
  });

  it('should pass the correct migrations directory', async () => {
    await runMigrations('postgresql://localhost/test', mockLogger);

    const callArgs = mockMigrate.mock.calls[0][0];
    expect(callArgs.dir).toMatch(/migrations$/);
  });

  it('should log migration start and success', async () => {
    await runMigrations('postgresql://localhost/test', mockLogger);

    expect(mockLogger.info).toHaveBeenCalledWith('Starting database migrations...');
    expect(mockLogger.info).toHaveBeenCalledWith('Database migrations completed successfully');
  });

  it('should throw on migration failure', async () => {
    const error = new Error('Migration failed: syntax error');
    mockMigrate.mockRejectedValueOnce(error);

    await expect(
      runMigrations('postgresql://localhost/test', mockLogger)
    ).rejects.toThrow('Migration failed: syntax error');

    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: error }),
      'Database migration failed'
    );
  });

  it('should use console as default logger', async () => {
    // Should not throw when no logger provided
    await expect(runMigrations('postgresql://localhost/test')).resolves.not.toThrow();
  });
});

describe('RedisService', () => {
  let RedisService;

  beforeEach(() => {
    vi.clearAllMocks();
    const mod = require('../redis');
    RedisService = mod.RedisService;
  });

  describe('in-memory fallback mode', () => {
    let redis;
    const mockLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

    beforeEach(async () => {
      redis = new RedisService(null, mockLogger);
      await redis.initialize();
    });

    it('should initialize in in-memory mode when REDIS_URL is absent', () => {
      expect(redis.isInMemoryMode).toBe(true);
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('in-memory fallback mode')
      );
    });

    it('should get/set string values', async () => {
      await redis.set('key1', 'value1');
      const result = await redis.get('key1');
      expect(result).toBe('value1');
    });

    it('should return null for non-existent key', async () => {
      const result = await redis.get('nonexistent');
      expect(result).toBeNull();
    });

    it('should set with TTL', async () => {
      await redis.set('ttl-key', 'value', 300);
      const result = await redis.get('ttl-key');
      expect(result).toBe('value');
    });

    it('should delete a key', async () => {
      await redis.set('del-key', 'value');
      const deleted = await redis.del('del-key');
      expect(deleted).toBe(1);

      const result = await redis.get('del-key');
      expect(result).toBeNull();
    });

    it('should return 0 when deleting non-existent key', async () => {
      const deleted = await redis.del('nonexistent');
      expect(deleted).toBe(0);
    });

    it('should support hash operations (hset, hget, hdel, hgetall)', async () => {
      await redis.hset('hash1', 'field1', 'value1');
      await redis.hset('hash1', 'field2', 'value2');

      expect(await redis.hget('hash1', 'field1')).toBe('value1');
      expect(await redis.hget('hash1', 'field2')).toBe('value2');
      expect(await redis.hget('hash1', 'nonexistent')).toBeNull();
      expect(await redis.hget('nonexistent', 'field1')).toBeNull();

      const all = await redis.hgetall('hash1');
      expect(all).toEqual({ field1: 'value1', field2: 'value2' });

      await redis.hdel('hash1', 'field1');
      expect(await redis.hget('hash1', 'field1')).toBeNull();

      expect(await redis.hgetall('nonexistent')).toBeNull();
    });

    it('should support set operations (sadd, smembers, srem)', async () => {
      await redis.sadd('set1', 'a');
      await redis.sadd('set1', 'b');
      await redis.sadd('set1', 'a'); // duplicate

      const members = await redis.smembers('set1');
      expect(members).toHaveLength(2);
      expect(members).toContain('a');
      expect(members).toContain('b');

      await redis.srem('set1', 'a');
      const afterRemove = await redis.smembers('set1');
      expect(afterRemove).toEqual(['b']);

      expect(await redis.smembers('nonexistent')).toEqual([]);
    });

    it('should return healthy for healthCheck', async () => {
      const result = await redis.healthCheck();
      expect(result.healthy).toBe(true);
      expect(typeof result.latencyMs).toBe('number');
    });

    it('should shut down cleanly', async () => {
      await redis.set('key', 'value', 300);
      await redis.shutdown();
      // No error thrown
    });
  });

  describe('constructor', () => {
    it('should set inMemory when no URL provided', () => {
      const redis = new RedisService(null);
      expect(redis.isInMemoryMode).toBe(true);
    });

    it('should set inMemory when empty string provided', () => {
      const redis = new RedisService('');
      expect(redis.isInMemoryMode).toBe(true);
    });

    it('should not be inMemory when URL is provided', () => {
      const redis = new RedisService('redis://localhost:6379');
      expect(redis.isInMemoryMode).toBe(false);
    });
  });
});
