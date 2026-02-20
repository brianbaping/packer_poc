import { vi } from 'vitest';
import { DatabaseService } from '../db';

const mockClient = {
  query: vi.fn(),
  release: vi.fn(),
};
const mockPool = {
  connect: vi.fn().mockResolvedValue(mockClient),
  query: vi.fn().mockResolvedValue({ rows: [] }),
  end: vi.fn().mockResolvedValue(undefined),
  on: vi.fn(),
};
const MockPool = vi.fn(() => mockPool);

describe('DatabaseService', () => {
  let db;
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    MockPool.mockImplementation(() => mockPool);
    mockPool.connect.mockResolvedValue(mockClient);
    mockPool.query.mockResolvedValue({ rows: [] });
    mockPool.end.mockResolvedValue(undefined);
    mockClient.query.mockResolvedValue({ rows: [] });
    mockClient.release.mockReturnValue(undefined);
    db = new DatabaseService('postgresql://localhost/test', mockLogger, MockPool);
  });

  describe('initialize()', () => {
    it('should create a pool and verify connection', async () => {
      await db.initialize();

      expect(MockPool).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionString: 'postgresql://localhost/test',
          max: 20,
          min: 2,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
          statement_timeout: 30000,
        })
      );
      expect(mockPool.connect).toHaveBeenCalled();
      expect(mockClient.release).toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith('Database connection established');
    });

    it('should retry with exponential backoff on connection failure', async () => {
      mockPool.connect
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockRejectedValueOnce(new Error('ECONNREFUSED'))
        .mockResolvedValueOnce(mockClient);

      await db.initialize(5);

      expect(mockPool.connect).toHaveBeenCalledTimes(3);
      expect(mockLogger.warn).toHaveBeenCalledTimes(2);
    });

    it('should throw after exhausting max retries', async () => {
      mockPool.connect.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(db.initialize(3)).rejects.toThrow('ECONNREFUSED');

      expect(mockPool.connect).toHaveBeenCalledTimes(3);
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ attempt: 3 }),
        'Failed to connect to database after maximum retries'
      );
    });

    it('should register an error handler on pool', async () => {
      await db.initialize();
      expect(mockPool.on).toHaveBeenCalledWith('error', expect.any(Function));
    });

    it('should retry up to 10 times by default', async () => {
      vi.useFakeTimers();
      mockPool.connect.mockRejectedValue(new Error('ECONNREFUSED'));

      const initPromise = db.initialize().catch((e) => e);

      // Advance through all retry delays
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(30001);
      }

      const error = await initPromise;
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toBe('ECONNREFUSED');

      expect(mockPool.connect).toHaveBeenCalledTimes(10);
      vi.useRealTimers();
    });
  });

  describe('query()', () => {
    it('should execute a parameterized query with $1..$n placeholders', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ id: '123', username: 'test' }],
      });
      await db.initialize();

      const result = await db.query('SELECT * FROM packer.users WHERE id = $1', ['123']);

      expect(mockPool.query).toHaveBeenCalledWith('SELECT * FROM packer.users WHERE id = $1', [
        '123',
      ]);
      expect(result.rows).toEqual([{ id: '123', username: 'test' }]);
    });

    it('should use empty array for params by default', async () => {
      await db.initialize();

      await db.query('SELECT 1');

      expect(mockPool.query).toHaveBeenCalledWith('SELECT 1', []);
    });

    it('should throw if not initialized', async () => {
      await expect(db.query('SELECT 1')).rejects.toThrow('DatabaseService not initialized');
    });
  });

  describe('withTransaction()', () => {
    it('should BEGIN, execute fn, and COMMIT on success', async () => {
      await db.initialize();
      const txResult = { rows: [{ id: '1' }] };
      const fn = vi.fn().mockResolvedValue(txResult);

      const result = await db.withTransaction(fn);

      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(fn).toHaveBeenCalledWith(mockClient);
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockClient.release).toHaveBeenCalled();
      expect(result).toBe(txResult);
    });

    it('should ROLLBACK on error and re-throw', async () => {
      await db.initialize();
      const error = new Error('Query failed');
      const fn = vi.fn().mockRejectedValue(error);

      await expect(db.withTransaction(fn)).rejects.toThrow('Query failed');

      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('should release client even when ROLLBACK fails', async () => {
      await db.initialize();
      const fn = vi.fn().mockRejectedValue(new Error('fail'));
      // Even with rollback working, client should be released
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockRejectedValueOnce(new Error('ROLLBACK fail')); // ROLLBACK

      // The ROLLBACK error propagates since fn already threw
      await expect(db.withTransaction(fn)).rejects.toThrow();
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('should throw if not initialized', async () => {
      await expect(db.withTransaction(() => {})).rejects.toThrow('DatabaseService not initialized');
    });
  });

  describe('healthCheck()', () => {
    it('should return { healthy: true, latencyMs } when DB is available', async () => {
      await db.initialize();

      const result = await db.healthCheck();

      expect(result.healthy).toBe(true);
      expect(typeof result.latencyMs).toBe('number');
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('should return { healthy: false, latencyMs } when query fails', async () => {
      await db.initialize();
      mockPool.query.mockRejectedValueOnce(new Error('Connection lost'));

      const result = await db.healthCheck();

      expect(result.healthy).toBe(false);
      expect(typeof result.latencyMs).toBe('number');
    });
  });

  describe('shutdown()', () => {
    it('should call pool.end()', async () => {
      await db.initialize();

      await db.shutdown();

      expect(mockPool.end).toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith('Database pool closed');
    });

    it('should be safe to call when not initialized', async () => {
      await db.shutdown(); // Should not throw
    });
  });
});

describe('schema-registry', () => {
  it('should export TABLE_NAMES with all 10 packer tables', () => {
    const { TABLE_NAMES } = require('../schema-registry');

    expect(TABLE_NAMES.USERS).toBe('packer.users');
    expect(TABLE_NAMES.WORK_SESSIONS).toBe('packer.work_sessions');
    expect(TABLE_NAMES.ACTIVITY_SNAPSHOTS).toBe('packer.activity_snapshots');
    expect(TABLE_NAMES.STATUS_LOGS).toBe('packer.status_logs');
    expect(TABLE_NAMES.API_LOGS).toBe('packer.api_logs');
    expect(TABLE_NAMES.ACTIVITY_LOGS).toBe('packer.activity_logs');
    expect(TABLE_NAMES.USER_SETTINGS).toBe('packer.user_settings');
    expect(TABLE_NAMES.REFRESH_TOKENS).toBe('packer.refresh_tokens');
    expect(TABLE_NAMES.SECURITY_AUDIT_LOG).toBe('packer.security_audit_log');
    expect(TABLE_NAMES.ERROR_REPORTS).toBe('packer.error_reports');
  });

  it('should be frozen (immutable)', () => {
    const { TABLE_NAMES } = require('../schema-registry');

    expect(Object.isFrozen(TABLE_NAMES)).toBe(true);
    expect(() => {
      TABLE_NAMES.NEW_TABLE = 'packer.new';
    }).toThrow();
  });

  it('should have exactly 10 entries', () => {
    const { TABLE_NAMES } = require('../schema-registry');
    expect(Object.keys(TABLE_NAMES)).toHaveLength(10);
  });
});
