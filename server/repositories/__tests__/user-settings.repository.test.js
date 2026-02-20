'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { UserSettingsRepository } = require('../user-settings.repository');

describe('UserSettingsRepository', () => {
  let repo;
  let mockDb;

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    repo = new UserSettingsRepository(mockDb);
  });

  describe('get()', () => {
    it('should return the raw JS value when setting exists', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ setting_value: { theme: 'dark', fontSize: 14 } }],
      });

      const result = await repo.get('u-001', 'preferences');

      expect(result).toEqual({ theme: 'dark', fontSize: 14 });
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('WHERE user_id = $1 AND setting_key = $2');
      expect(params).toEqual(['u-001', 'preferences']);
    });

    it('should return null when key does not exist', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.get('u-001', 'nonexistent');

      expect(result).toBeNull();
    });

    it('should return string values correctly', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ setting_value: 'simple-string' }],
      });

      const result = await repo.get('u-001', 'name');

      expect(result).toBe('simple-string');
    });

    it('should return number values correctly', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ setting_value: 42 }],
      });

      const result = await repo.get('u-001', 'count');

      expect(result).toBe(42);
    });
  });

  describe('set()', () => {
    it('should use INSERT ... ON CONFLICT upsert pattern', async () => {
      const row = {
        id: 'us-001',
        user_id: 'u-001',
        setting_key: 'theme',
        setting_value: { mode: 'dark' },
        created_at: '2026-02-20T10:00:00Z',
        updated_at: '2026-02-20T10:00:00Z',
      };
      mockDb.query.mockResolvedValue({ rows: [row] });

      const result = await repo.set('u-001', 'theme', { mode: 'dark' });

      expect(result).toEqual(row);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('INSERT INTO packer.user_settings');
      expect(sql).toContain('ON CONFLICT (user_id, setting_key)');
      expect(sql).toContain('DO UPDATE SET setting_value = EXCLUDED.setting_value');
      expect(sql).toContain('updated_at = NOW()');
      expect(params[0]).toBe('u-001');
      expect(params[1]).toBe('theme');
      expect(params[2]).toBe(JSON.stringify({ mode: 'dark' }));
    });

    it('should handle primitive values', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ setting_value: 42 }],
      });

      await repo.set('u-001', 'count', 42);

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[2]).toBe('42');
    });

    it('should handle string values', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ setting_value: 'hello' }],
      });

      await repo.set('u-001', 'greeting', 'hello');

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[2]).toBe('"hello"');
    });
  });

  describe('getAll()', () => {
    it('should return flat { settingKey: value } object', async () => {
      mockDb.query.mockResolvedValue({
        rows: [
          { setting_key: 'theme', setting_value: { mode: 'dark' } },
          { setting_key: 'fontSize', setting_value: 14 },
          { setting_key: 'language', setting_value: 'en' },
        ],
      });

      const result = await repo.getAll('u-001');

      expect(result).toEqual({
        theme: { mode: 'dark' },
        fontSize: 14,
        language: 'en',
      });
    });

    it('should return empty object when no settings exist', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.getAll('u-001');

      expect(result).toEqual({});
    });

    it('should query with correct user_id', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.getAll('u-001');

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('WHERE user_id = $1');
      expect(params).toEqual(['u-001']);
    });
  });

  describe('delete()', () => {
    it('should return true when a row was deleted', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 1 });

      const result = await repo.delete('u-001', 'theme');

      expect(result).toBe(true);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('DELETE FROM packer.user_settings');
      expect(sql).toContain('WHERE user_id = $1 AND setting_key = $2');
      expect(params).toEqual(['u-001', 'theme']);
    });

    it('should return false when no row was deleted', async () => {
      mockDb.query.mockResolvedValue({ rowCount: 0 });

      const result = await repo.delete('u-001', 'nonexistent');

      expect(result).toBe(false);
    });
  });

  describe('uses TABLE_NAMES', () => {
    it('should reference packer.user_settings table', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.get('u-001', 'test');

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.user_settings');
    });
  });
});
