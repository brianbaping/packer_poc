'use strict';

const { describe, it, expect, vi } = require('vitest');

vi.mock('../../observability/logger', () => ({
  logger: {
    child: vi.fn().mockReturnValue({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }),
    info: vi.fn(),
    level: 'info',
  },
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('Request Logger Middleware', () => {
  it('correlationIdMiddleware attaches X-Correlation-ID to response', () => {
    const { correlationIdMiddleware } = require('../request-logger.middleware');
    const middleware = correlationIdMiddleware();

    const req = { headers: {} };
    const res = {
      setHeader: vi.fn(),
    };
    const next = vi.fn();

    middleware(req, res, next);

    expect(req.correlationId).toBeDefined();
    expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-ID', req.correlationId);
    expect(next).toHaveBeenCalled();
  });

  it('preserves incoming X-Correlation-ID', () => {
    const { correlationIdMiddleware } = require('../request-logger.middleware');
    const middleware = correlationIdMiddleware();

    const req = { headers: { 'x-correlation-id': 'existing-id-123' } };
    const res = { setHeader: vi.fn() };
    const next = vi.fn();

    middleware(req, res, next);

    expect(req.correlationId).toBe('existing-id-123');
    expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-ID', 'existing-id-123');
  });
});
