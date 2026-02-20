'use strict';

/**
 * Configuration Service
 *
 * Loads configuration from Azure App Configuration (with Key Vault integration)
 * and falls back to process.env when Azure is unavailable.
 *
 * Usage:
 *   const config = new ConfigurationService();
 *   await config.initialize();
 *   const value = config.get('JWT_SECRET', 'default');
 */

class ConfigurationService {
  /**
   * @param {Object} [options]
   * @param {Object} [options.logger] - pino logger instance
   */
  constructor(options = {}) {
    this._store = new Map();
    this._initialized = false;
    this._azureAvailable = false;
    this._logger = options.logger || console;
  }

  /**
   * Initialize configuration by attempting Azure App Configuration,
   * then falling back to environment variables.
   * Must be called before get().
   * @returns {Promise<void>}
   */
  async initialize() {
    // Always load env vars first as baseline
    this._loadEnvVars();

    const endpoint = process.env.AZURE_APP_CONFIG_ENDPOINT;
    if (endpoint) {
      await this._loadAzureAppConfig(endpoint);
    } else {
      this._log('info', 'AZURE_APP_CONFIG_ENDPOINT not set — using environment variables');
    }

    // Load Key Vault secrets if URI is configured
    const keyVaultUri = process.env.AZURE_KEYVAULT_URI || this._store.get('AZURE_KEYVAULT_URI');
    if (keyVaultUri) {
      await this._loadKeyVaultSecrets(keyVaultUri);
    }

    this._initialized = true;
    this._log('info', 'ConfigurationService initialized');
  }

  /**
   * Get a configuration value.
   * @param {string} key - The configuration key
   * @param {*} [defaultValue] - Default value if key is not found
   * @returns {*} The configuration value or defaultValue
   */
  get(key, defaultValue = undefined) {
    if (this._store.has(key)) {
      return this._store.get(key);
    }
    return defaultValue;
  }

  /**
   * Check whether the service has been initialized.
   * @returns {boolean}
   */
  get initialized() {
    return this._initialized;
  }

  /**
   * Check whether Azure App Configuration was available.
   * @returns {boolean}
   */
  get azureAvailable() {
    return this._azureAvailable;
  }

  // ---------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------

  /**
   * Load all relevant environment variables into the store.
   * @private
   */
  _loadEnvVars() {
    const keys = [
      'CORS_ALLOWED_ORIGINS',
      'DATABASE_URL',
      'REDIS_URL',
      'JWT_SECRET',
      'JWT_REFRESH_SECRET',
      'JWT_EXPIRES_IN',
      'JWT_REFRESH_EXPIRES_IN',
      'FCM_PROJECT_ID',
      'FCM_CLIENT_EMAIL',
      'FCM_PRIVATE_KEY',
      'AZURE_APP_CONFIG_ENDPOINT',
      'AZURE_KEYVAULT_URI',
      'AZURE_AD_TENANT_ID',
      'AZURE_AD_CLIENT_ID',
      'AZURE_AD_CLIENT_SECRET',
      'AZURE_AD_SCOPE',
      'MES_API_BASE_URL',
      'MES_SUBSCRIPTION_KEY',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'LOG_LEVEL',
      'NODE_ENV',
      'PORT',
    ];

    for (const key of keys) {
      if (process.env[key] !== undefined) {
        this._store.set(key, process.env[key]);
      }
    }
  }

  /**
   * Attempt to load keys from Azure App Configuration.
   * On failure, logs a warning and falls back to env vars (already loaded).
   * @param {string} endpoint
   * @private
   */
  async _loadAzureAppConfig(endpoint) {
    const maxAttempts = 3;
    const baseDelayMs = 1000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const { AppConfigurationClient } = require('@azure/app-configuration');
        const { DefaultAzureCredential } = require('@azure/identity');

        const credential = new DefaultAzureCredential();
        const client = new AppConfigurationClient(endpoint, credential);

        // Load all keys with packer: prefix
        const settings = client.listConfigurationSettings({ keyFilter: 'packer:*' });

        for await (const setting of settings) {
          // Strip "packer:" prefix and map to our key convention
          const key = setting.key
            .replace(/^packer:/, '')
            .toUpperCase()
            .replace(/[-.]/g, '_');
          this._store.set(key, setting.value);
        }

        this._azureAvailable = true;
        this._log('info', `Azure App Configuration loaded from ${endpoint}`);
        return;
      } catch (err) {
        if (attempt < maxAttempts) {
          const delay = baseDelayMs * Math.pow(2, attempt - 1);
          this._log(
            'warn',
            `Azure App Config attempt ${attempt}/${maxAttempts} failed, retrying in ${delay}ms: ${err.message}`
          );
          await this._sleep(delay);
        } else {
          this._log(
            'warn',
            `Azure App Configuration unavailable after ${maxAttempts} attempts — falling back to env vars: ${err.message}`
          );
        }
      }
    }
  }

  /**
   * Load secrets from Azure Key Vault. Secrets override existing values.
   * @param {string} vaultUri
   * @private
   */
  async _loadKeyVaultSecrets(vaultUri) {
    const maxAttempts = 3;
    const baseDelayMs = 1000;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const { SecretClient } = require('@azure/keyvault-secrets');
        const { DefaultAzureCredential } = require('@azure/identity');

        const credential = new DefaultAzureCredential();
        const client = new SecretClient(vaultUri, credential);

        // Retrieve all secrets and map names to config keys
        const secrets = client.listPropertiesOfSecrets();
        for await (const secretProperties of secrets) {
          const secret = await client.getSecret(secretProperties.name);
          const key = secretProperties.name.toUpperCase().replace(/-/g, '_');
          this._store.set(key, secret.value);
        }

        this._log('info', `Azure Key Vault secrets loaded from ${vaultUri}`);
        return;
      } catch (err) {
        if (attempt < maxAttempts) {
          const delay = baseDelayMs * Math.pow(2, attempt - 1);
          this._log(
            'warn',
            `Key Vault attempt ${attempt}/${maxAttempts} failed, retrying in ${delay}ms: ${err.message}`
          );
          await this._sleep(delay);
        } else {
          this._log(
            'warn',
            `Azure Key Vault unavailable after ${maxAttempts} attempts: ${err.message}`
          );
        }
      }
    }
  }

  /**
   * @param {string} level
   * @param {string} msg
   * @private
   */
  _log(level, msg) {
    if (this._logger && typeof this._logger[level] === 'function') {
      this._logger[level](msg);
    }
  }

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   * @private
   */
  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = ConfigurationService;
