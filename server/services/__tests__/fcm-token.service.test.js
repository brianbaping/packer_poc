'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');

// Mock jsonwebtoken
vi.mock('jsonwebtoken', () => ({
  sign: vi.fn().mockReturnValue('mock-signed-jwt'),
}));

// Mock logger
vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('FcmTokenService', () => {
  let FcmTokenService;
  let jwt;
  let service;
  const mockConfig = {
    projectId: 'test-project-id',
    privateKey: '-----BEGIN RSA PRIVATE KEY-----\nMOCK\n-----END RSA PRIVATE KEY-----',
    clientEmail: 'test@test.iam.gserviceaccount.com',
  };

  beforeEach(() => {
    vi.resetModules();

    // Re-apply mocks after reset
    vi.mock('jsonwebtoken', () => ({
      sign: vi.fn().mockReturnValue('mock-signed-jwt'),
    }));
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));

    FcmTokenService = require('../fcm-token.service');
    jwt = require('jsonwebtoken');
    service = new FcmTokenService(mockConfig);

    // Mock global fetch
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ access_token: 'mock-access-token' }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete global.fetch;
  });

  it('getAccessToken() returns an access token from token exchange', async () => {
    const token = await service.getAccessToken();
    expect(token).toBe('mock-access-token');
    expect(global.fetch).toHaveBeenCalledOnce();
  });

  it('getAccessToken() returns cached token on second call without making HTTP request', async () => {
    await service.getAccessToken();
    await service.getAccessToken();

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('JWT signing uses RS256', async () => {
    await service.getAccessToken();
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({
        iss: mockConfig.clientEmail,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
      }),
      mockConfig.privateKey,
      { algorithm: 'RS256' }
    );
  });

  it('cache expires after 55 minutes', async () => {
    await service.getAccessToken();

    // Advance time past 55 minutes
    const originalNow = Date.now;
    Date.now = () => originalNow() + 56 * 60 * 1000;

    await service.getAccessToken();
    expect(global.fetch).toHaveBeenCalledTimes(2);

    Date.now = originalNow;
  });

  it('throws on failed token exchange', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: vi.fn().mockResolvedValue('invalid_grant'),
    });

    await expect(service.getAccessToken()).rejects.toThrow('FCM token exchange failed');
  });

  it('clearCache forces new token fetch', async () => {
    await service.getAccessToken();
    service.clearCache();
    await service.getAccessToken();

    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('projectId getter returns configured project ID', () => {
    expect(service.projectId).toBe('test-project-id');
  });

  it('FCM_PROJECT_ID is never hardcoded in the service', () => {
    // The service takes projectId from config, not a constant
    const service2 = new FcmTokenService({
      ...mockConfig,
      projectId: 'different-project',
    });
    expect(service2.projectId).toBe('different-project');
  });
});
