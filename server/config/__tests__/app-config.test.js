'use strict';

const { describe, it, expect, beforeEach, afterEach, vi } = require('vitest');

describe('ConfigurationService', () => {
  let ConfigurationService;
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    // Clear modules cache so each test gets fresh requires
    vi.resetModules();
    ConfigurationService = require('../app-config');
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  describe('initialize()', () => {
    it('resolves successfully when AZURE_APP_CONFIG_ENDPOINT is unset', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      const config = new ConfigurationService();
      await expect(config.initialize()).resolves.toBeUndefined();
      expect(config.initialized).toBe(true);
      expect(config.azureAvailable).toBe(false);
    });

    it('loads env vars into the store on initialize', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:3000';
      process.env.JWT_SECRET = 'test-secret';
      process.env.LOG_LEVEL = 'debug';
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('CORS_ALLOWED_ORIGINS')).toBe('http://localhost:3000');
      expect(config.get('JWT_SECRET')).toBe('test-secret');
      expect(config.get('LOG_LEVEL')).toBe('debug');
    });

    it('returns defaultValue for missing keys', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      delete process.env.SOME_MISSING_KEY;

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('SOME_MISSING_KEY', 'fallback')).toBe('fallback');
      expect(config.get('SOME_MISSING_KEY')).toBeUndefined();
    });
  });

  describe('Azure App Configuration fallback', () => {
    it('falls back gracefully when Azure App Config throws', async () => {
      process.env.AZURE_APP_CONFIG_ENDPOINT = 'https://fake.azconfig.io';
      process.env.JWT_SECRET = 'from-env';

      // Mock the Azure module to throw
      vi.mock('@azure/app-configuration', () => {
        return {
          AppConfigurationClient: vi.fn().mockImplementation(() => {
            throw new Error('Connection refused');
          }),
        };
      });
      vi.mock('@azure/identity', () => {
        return {
          DefaultAzureCredential: vi.fn(),
        };
      });

      const config = new ConfigurationService();
      // Should not throw
      await expect(config.initialize()).resolves.toBeUndefined();
      expect(config.initialized).toBe(true);
      expect(config.azureAvailable).toBe(false);
      // Env fallback still works
      expect(config.get('JWT_SECRET')).toBe('from-env');
    });
  });

  describe('Azure Key Vault integration', () => {
    it('skips Key Vault loading when AZURE_KEYVAULT_URI is not set', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      delete process.env.AZURE_KEYVAULT_URI;

      const config = new ConfigurationService();
      await config.initialize();
      expect(config.initialized).toBe(true);
    });

    it('handles Key Vault failure gracefully', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      process.env.AZURE_KEYVAULT_URI = 'https://fake.vault.azure.net';

      vi.mock('@azure/keyvault-secrets', () => {
        return {
          SecretClient: vi.fn().mockImplementation(() => {
            throw new Error('Vault unreachable');
          }),
        };
      });
      vi.mock('@azure/identity', () => {
        return {
          DefaultAzureCredential: vi.fn(),
        };
      });

      const config = new ConfigurationService();
      await expect(config.initialize()).resolves.toBeUndefined();
      expect(config.initialized).toBe(true);
    });
  });

  describe('get()', () => {
    it('returns value from env var when Azure unavailable', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      process.env.DATABASE_URL = 'postgres://localhost:5432/test';

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('DATABASE_URL')).toBe('postgres://localhost:5432/test');
    });

    it('returns defaultValue when key does not exist', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('NONEXISTENT_KEY', 'default-val')).toBe('default-val');
    });

    it('returns undefined when key does not exist and no default provided', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('NONEXISTENT_KEY')).toBeUndefined();
    });

    it('supports all documented config keys from env', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      process.env.REDIS_URL = 'redis://localhost:6379';
      process.env.NODE_ENV = 'test';
      process.env.PORT = '3002';
      process.env.FCM_PROJECT_ID = 'test-project';

      const config = new ConfigurationService();
      await config.initialize();

      expect(config.get('REDIS_URL')).toBe('redis://localhost:6379');
      expect(config.get('NODE_ENV')).toBe('test');
      expect(config.get('PORT')).toBe('3002');
      expect(config.get('FCM_PROJECT_ID')).toBe('test-project');
    });
  });

  describe('logger support', () => {
    it('uses custom logger when provided', async () => {
      delete process.env.AZURE_APP_CONFIG_ENDPOINT;
      const mockLogger = {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };

      const config = new ConfigurationService({ logger: mockLogger });
      await config.initialize();

      expect(mockLogger.info).toHaveBeenCalled();
    });
  });
});
