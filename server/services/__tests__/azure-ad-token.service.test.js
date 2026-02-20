'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');

vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('AzureAdTokenService', () => {
  let AzureAdTokenService;
  let mockRedis;
  let service;

  const mockConfig = {
    tenantId: 'test-tenant',
    clientId: 'test-client-id',
    clientSecret: 'test-secret',
    scope: 'https://api.test/.default',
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

    AzureAdTokenService = require('../azure-ad-token.service');

    mockRedis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
    };

    service = new AzureAdTokenService({
      ...mockConfig,
      redis: mockRedis,
    });

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        access_token: 'mock-azure-token',
        expires_in: 3600,
      }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete global.fetch;
  });

  it('getToken() fetches and returns token', async () => {
    const token = await service.getToken();
    expect(token).toBe('mock-azure-token');
  });

  it('getToken() returns cached token from Redis on second call', async () => {
    mockRedis.get.mockResolvedValue('cached-token');

    const token = await service.getToken();
    expect(token).toBe('cached-token');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('stores token in Redis with correct TTL (expires_in - 300 seconds)', async () => {
    await service.getToken();

    expect(mockRedis.set).toHaveBeenCalledWith(
      'azure_ad_token',
      'mock-azure-token',
      3300 // 3600 - 300
    );
  });

  it('retry logic triggers on HTTP 500 responses (max 3 attempts with backoff)', async () => {
    let attempts = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      attempts++;
      if (attempts < 3) {
        return {
          ok: false,
          status: 500,
          text: vi.fn().mockResolvedValue('Internal Server Error'),
        };
      }
      return {
        ok: true,
        json: vi.fn().mockResolvedValue({
          access_token: 'retry-token',
          expires_in: 3600,
        }),
      };
    });

    // Stub sleep to avoid real delays
    service._sleep = vi.fn().mockResolvedValue(undefined);

    const token = await service.getToken();
    expect(token).toBe('retry-token');
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it('throws after max retries exhausted', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: vi.fn().mockResolvedValue('Server Error'),
    });

    service._sleep = vi.fn().mockResolvedValue(undefined);

    await expect(service.getToken()).rejects.toThrow('Azure AD token request failed (500)');
  });

  it('validateToken() returns false for expired tokens', () => {
    // Create a token with expired exp claim
    const payload = { exp: Math.floor(Date.now() / 1000) - 60 };
    const fakeToken = `eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;

    expect(service.validateToken(fakeToken)).toBe(false);
  });

  it('validateToken() returns true for valid tokens', () => {
    const payload = { exp: Math.floor(Date.now() / 1000) + 3600 };
    const fakeToken = `eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;

    expect(service.validateToken(fakeToken)).toBe(true);
  });

  it('validateToken() returns false for malformed tokens', () => {
    expect(service.validateToken('not-a-jwt')).toBe(false);
  });

  it('handles Redis failure gracefully and still fetches token', async () => {
    mockRedis.get.mockRejectedValue(new Error('Redis down'));

    const token = await service.getToken();
    expect(token).toBe('mock-azure-token');
  });
});
