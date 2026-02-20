'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');
const { UserRepository } = require('../user.repository');

describe('UserRepository', () => {
  let repo;
  let mockDb;
  let mockRedis;

  const sampleUser = {
    id: 'u-001',
    username: 'packer1',
    password_hash: '$2b$12$hash',
    display_name: 'Packer One',
    workstation_id: 'WS-01',
    roles: ['packer'],
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };

    mockRedis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(1),
    };

    repo = new UserRepository(mockDb, mockRedis);
  });

  describe('findById()', () => {
    it('should return user from DB when cache miss', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      const result = await repo.findById('u-001');

      expect(result).toEqual(sampleUser);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE id = $1'),
        ['u-001']
      );
    });

    it('should return user from cache on cache hit', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify(sampleUser));

      const result = await repo.findById('u-001');

      expect(result).toEqual(sampleUser);
      expect(mockDb.query).not.toHaveBeenCalled();
    });

    it('should cache DB result on cache miss', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      await repo.findById('u-001');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'user:u-001',
        JSON.stringify(sampleUser),
        300
      );
    });

    it('should return null when user not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findById('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('findByUsername()', () => {
    it('should return user from DB when cache miss', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      const result = await repo.findByUsername('packer1');

      expect(result).toEqual(sampleUser);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE username = $1'),
        ['packer1']
      );
    });

    it('should hit Redis cache on second call', async () => {
      // First call: cache miss, query DB
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });
      await repo.findByUsername('packer1');

      // Simulate cached value available on second call
      mockRedis.get.mockResolvedValue(JSON.stringify(sampleUser));

      const result = await repo.findByUsername('packer1');

      expect(result).toEqual(sampleUser);
      // DB should have been called only once (first call)
      expect(mockDb.query).toHaveBeenCalledTimes(1);
    });

    it('should return null when username not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findByUsername('nonexistent');

      expect(result).toBeNull();
    });

    it('should cache result with 5 minute TTL', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      await repo.findByUsername('packer1');

      expect(mockRedis.set).toHaveBeenCalledWith(
        'user:username:packer1',
        JSON.stringify(sampleUser),
        300
      );
    });
  });

  describe('findAll()', () => {
    it('should return all users without filters', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      const result = await repo.findAll();

      expect(result).toEqual([sampleUser]);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY username ASC'),
        []
      );
    });

    it('should filter by role', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      await repo.findAll({ role: 'packer' });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('$1 = ANY(roles)'),
        ['packer']
      );
    });

    it('should filter by isActive', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findAll({ isActive: true });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('is_active = $1'),
        [true]
      );
    });

    it('should combine multiple filters', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findAll({ role: 'packer', isActive: true });

      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('$1 = ANY(roles)');
      expect(sql).toContain('is_active = $2');
      expect(params).toEqual(['packer', true]);
    });
  });

  describe('create()', () => {
    it('should insert a new user and return it', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      const result = await repo.create({
        username: 'packer1',
        passwordHash: '$2b$12$hash',
        displayName: 'Packer One',
        workstationId: 'WS-01',
        roles: ['packer'],
      });

      expect(result).toEqual(sampleUser);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO'),
        ['packer1', '$2b$12$hash', 'Packer One', 'WS-01', ['packer']]
      );
    });

    it('should invalidate cache on create', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      await repo.create({
        username: 'packer1',
        passwordHash: '$2b$12$hash',
        roles: ['packer'],
      });

      expect(mockRedis.del).toHaveBeenCalledWith('user:username:packer1');
    });

    it('should handle optional fields', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      await repo.create({
        username: 'packer1',
        passwordHash: '$2b$12$hash',
      });

      const [, params] = mockDb.query.mock.calls[0];
      expect(params[2]).toBeNull(); // displayName
      expect(params[3]).toBeNull(); // workstationId
      expect(params[4]).toEqual([]); // roles default
    });
  });

  describe('update()', () => {
    it('should update specified fields', async () => {
      const updatedUser = { ...sampleUser, display_name: 'Updated Name' };
      mockDb.query.mockResolvedValue({ rows: [updatedUser] });

      const result = await repo.update('u-001', { displayName: 'Updated Name' });

      expect(result).toEqual(updatedUser);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('display_name = $1');
      expect(sql).toContain('updated_at = NOW()');
      expect(params).toContain('Updated Name');
      expect(params).toContain('u-001');
    });

    it('should invalidate cache after update', async () => {
      const updatedUser = { ...sampleUser };
      mockDb.query.mockResolvedValue({ rows: [updatedUser] });

      await repo.update('u-001', { displayName: 'New Name' });

      expect(mockRedis.del).toHaveBeenCalledWith('user:u-001');
      expect(mockRedis.del).toHaveBeenCalledWith('user:username:packer1');
    });

    it('should return null when user not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.update('nonexistent', { displayName: 'X' });

      expect(result).toBeNull();
    });
  });

  describe('softDelete()', () => {
    it('should set is_active=false and update updated_at', async () => {
      const deletedUser = { ...sampleUser, is_active: false };
      mockDb.query.mockResolvedValue({ rows: [deletedUser] });

      const result = await repo.softDelete('u-001');

      expect(result.is_active).toBe(false);
      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('is_active = false');
      expect(sql).toContain('updated_at = NOW()');
    });

    it('should invalidate cache after soft delete', async () => {
      const deletedUser = { ...sampleUser, is_active: false };
      mockDb.query.mockResolvedValue({ rows: [deletedUser] });

      await repo.softDelete('u-001');

      expect(mockRedis.del).toHaveBeenCalledWith('user:u-001');
      expect(mockRedis.del).toHaveBeenCalledWith('user:username:packer1');
    });

    it('should return null when user not found', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.softDelete('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('findByRole()', () => {
    it('should use PostgreSQL array containment with $1 = ANY(roles)', async () => {
      mockDb.query.mockResolvedValue({ rows: [sampleUser] });

      const result = await repo.findByRole('packer');

      expect(result).toEqual([sampleUser]);
      const [sql, params] = mockDb.query.mock.calls[0];
      expect(sql).toContain('$1 = ANY(roles)');
      expect(sql).toContain('is_active = true');
      expect(params).toEqual(['packer']);
    });

    it('should return empty array when no users with role', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      const result = await repo.findByRole('admin');

      expect(result).toEqual([]);
    });
  });

  describe('uses TABLE_NAMES', () => {
    it('should reference packer.users table via TABLE_NAMES', async () => {
      mockDb.query.mockResolvedValue({ rows: [] });

      await repo.findById('test');

      const [sql] = mockDb.query.mock.calls[0];
      expect(sql).toContain('packer.users');
    });
  });
});
