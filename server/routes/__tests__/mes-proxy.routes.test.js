'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');
const express = require('express');
const request = require('supertest');
const createMesProxyRoutes = require('../mes-proxy.routes');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('MES Proxy Routes', () => {
  let app;
  let mockAzureAdTokenService, mockConfig;

  function makeAuth() {
    return (req, _res, next) => {
      req.user = { id: '1', username: 'packer', roles: ['packer'] };
      next();
    };
  }

  beforeEach(() => {
    mockAzureAdTokenService = {
      getToken: vi.fn().mockResolvedValue('azure-token-123'),
    };

    mockConfig = {
      get: vi.fn((key) => {
        if (key === 'MES_API_BASE_URL') return 'https://api.example.com';
        if (key === 'MES_SUBSCRIPTION_KEY') return 'sub-key-123';
        return undefined;
      }),
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: vi.fn().mockReturnValue('application/json') },
      json: vi.fn().mockResolvedValue({ data: 'test' }),
    });

    app = express();
    app.use(express.json());
    app.use(
      '/api/services',
      createMesProxyRoutes({
        azureAdTokenService: mockAzureAdTokenService,
        config: mockConfig,
        authenticate: makeAuth(),
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete global.fetch;
  });

  it('forwards the correct Authorization: Bearer {token} header', async () => {
    await request(app).get('/api/services/test-endpoint');

    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.example.com/test-endpoint',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer azure-token-123',
        }),
      })
    );
  });

  it('forwards Ocp-Apim-Subscription-Key header from config', async () => {
    await request(app).get('/api/services/test');

    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'Ocp-Apim-Subscription-Key': 'sub-key-123',
        }),
      })
    );
  });

  it('returns 503 when MES_API_BASE_URL is not configured', async () => {
    mockConfig.get = vi.fn(() => undefined);

    const res = await request(app).get('/api/services/test');
    expect(res.status).toBe(503);
  });
});
