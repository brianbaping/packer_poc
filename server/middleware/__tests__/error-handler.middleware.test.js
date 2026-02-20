'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('Error Handler Middleware', () => {
  let errorHandler, AuthError, NotFoundError;
  let mockReq, mockRes, mockNext;

  beforeEach(() => {
    vi.resetModules();
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));

    ({ errorHandler, AuthError, NotFoundError } = require('../error-handler.middleware'));

    mockReq = { url: '/test' };
    mockRes = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    mockNext = vi.fn();
  });

  it('returns 500 without stack trace when NODE_ENV=production', () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    errorHandler(new Error('secret error'), mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(500);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'Internal Server Error',
        message: 'An unexpected error occurred',
      })
    );

    process.env.NODE_ENV = originalEnv;
  });

  it('returns error message in non-production', () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';

    errorHandler(new Error('visible error'), mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(500);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'visible error' })
    );

    process.env.NODE_ENV = originalEnv;
  });

  it('handles AuthError with 401 status', () => {
    errorHandler(new AuthError('Token expired'), mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'AuthError', message: 'Token expired' })
    );
  });

  it('handles NotFoundError with 404 status', () => {
    errorHandler(new NotFoundError('User not found'), mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(404);
  });

  it('handles ZodError with 400 and field details', () => {
    const { ZodError } = require('zod');
    const zodErr = new ZodError([
      {
        code: 'invalid_type',
        expected: 'string',
        received: 'undefined',
        path: ['name'],
        message: 'Required',
      },
    ]);

    errorHandler(zodErr, mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'Validation Error',
        details: expect.arrayContaining([
          expect.objectContaining({ field: 'name' }),
        ]),
      })
    );
  });
});
