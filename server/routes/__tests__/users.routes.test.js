const express = require('express');
const request = require('supertest');
const createUserRoutes = require('../users.routes');

vi.mock('../../services/security-audit.service', () => ({
  AUDIT_EVENT_TYPES: {
    USER_CREATED: 'USER_CREATED',
    USER_UPDATED: 'USER_UPDATED',
    USER_DELETED: 'USER_DELETED',
  },
}));

describe('User Management Routes', () => {
  let app;
  let mockUserRepo, mockAuditService;

  function makeAuthMiddleware(roles = ['admin']) {
    return (req, _res, next) => {
      req.user = { id: 'admin-1', username: 'admin', roles };
      next();
    };
  }

  beforeEach(() => {
    mockUserRepo = {
      findAll: vi
        .fn()
        .mockResolvedValue([
          { id: '1', username: 'alice', display_name: 'Alice', roles: ['packer'], is_active: true },
        ]),
      create: vi.fn().mockResolvedValue({
        id: '2',
        username: 'newuser',
        display_name: 'New User',
        roles: ['packer'],
        is_active: true,
      }),
      update: vi.fn().mockResolvedValue({
        id: '1',
        username: 'alice',
        display_name: 'Updated Alice',
        roles: ['packer'],
      }),
      softDelete: vi.fn().mockResolvedValue({ id: '1' }),
    };

    mockAuditService = { log: vi.fn() };
  });

  function buildApp(roles = ['admin']) {
    app = express();
    app.use(express.json());
    app.use(
      '/api/users',
      createUserRoutes({
        userRepo: mockUserRepo,
        auditService: mockAuditService,
        authenticate: makeAuthMiddleware(roles),
      })
    );
    return app;
  }

  describe('POST /api/users', () => {
    it('with missing password returns 400 with validation error', async () => {
      buildApp();
      const res = await request(app)
        .post('/api/users')
        .send({ username: 'test', displayName: 'Test', roles: ['packer'] });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation Error');
    });

    it('with password < 6 chars returns 400', async () => {
      buildApp();
      const res = await request(app)
        .post('/api/users')
        .send({ username: 'test', password: 'abc', displayName: 'Test', roles: ['packer'] });

      expect(res.status).toBe(400);
    });

    it('stores bcrypt hash (not plaintext) in DB', async () => {
      buildApp();
      await request(app)
        .post('/api/users')
        .send({
          username: 'test',
          password: 'password123',
          displayName: 'Test',
          roles: ['packer'],
        });

      expect(mockUserRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          passwordHash: expect.stringMatching(/^\$2[aby]\$/),
        })
      );
    });

    it('logs USER_CREATED audit event', async () => {
      buildApp();
      await request(app)
        .post('/api/users')
        .send({
          username: 'test',
          password: 'password123',
          displayName: 'Test',
          roles: ['packer'],
        });

      expect(mockAuditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'USER_CREATED' })
      );
    });
  });

  describe('GET /api/users', () => {
    it('returns users list for admin', async () => {
      buildApp();
      const res = await request(app).get('/api/users');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('called by packer-role user returns 403', async () => {
      buildApp(['packer']);
      const res = await request(app).get('/api/users');
      expect(res.status).toBe(403);
    });
  });

  describe('DELETE /api/users/:userId', () => {
    it('returns 404 when userId does not exist', async () => {
      mockUserRepo.softDelete.mockResolvedValue(null);
      buildApp();
      const res = await request(app).delete('/api/users/nonexistent');
      expect(res.status).toBe(404);
    });

    it('soft-deletes user successfully', async () => {
      buildApp();
      const res = await request(app).delete('/api/users/user-1');
      expect(res.status).toBe(200);
      expect(mockUserRepo.softDelete).toHaveBeenCalledWith('user-1');
    });
  });

  describe('PUT /api/users/:userId', () => {
    it('returns 404 when user not found', async () => {
      mockUserRepo.update.mockResolvedValue(null);
      buildApp();
      const res = await request(app).put('/api/users/nonexistent').send({ displayName: 'Updated' });
      expect(res.status).toBe(404);
    });
  });
});
