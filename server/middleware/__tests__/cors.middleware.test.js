'use strict';

const { describe, it, expect, vi } = require('vitest');

describe('CORS Middleware', () => {
  it('creates cors middleware with configured origins', () => {
    const createCorsMiddleware = require('../cors.middleware');

    const mockConfig = {
      get: vi.fn((key, def) => {
        if (key === 'CORS_ALLOWED_ORIGINS') return 'http://localhost:3000,http://localhost:5173';
        return def;
      }),
    };

    const middleware = createCorsMiddleware(mockConfig);
    expect(typeof middleware).toBe('function');
  });

  it('defaults to * when CORS_ALLOWED_ORIGINS not set', () => {
    const createCorsMiddleware = require('../cors.middleware');

    const mockConfig = {
      get: vi.fn(() => '*'),
    };

    const middleware = createCorsMiddleware(mockConfig);
    expect(typeof middleware).toBe('function');
  });
});
