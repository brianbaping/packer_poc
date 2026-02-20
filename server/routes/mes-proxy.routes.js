'use strict';

/**
 * MES Proxy Routes
 *
 * ALL /api/services/* - Proxy to external MES API with circuit breaker
 */

const express = require('express');
const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'mes-proxy' });

const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 500;
const TIMEOUT_MS = 30000;
const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_RESET_MS = 30000;

/**
 * @param {Object} deps
 * @param {Object} deps.azureAdTokenService
 * @param {Object} deps.config
 * @param {Function} deps.authenticate
 * @returns {import('express').Router}
 */
function createMesProxyRoutes({ azureAdTokenService, config, authenticate }) {
  const router = express.Router();
  router.use(authenticate);

  // Circuit breaker state
  let consecutiveFailures = 0;
  let circuitOpenUntil = 0;

  router.all('/*', async (req, res, next) => {
    try {
      // Check circuit breaker
      if (Date.now() < circuitOpenUntil) {
        return res.status(503).json({
          error: 'Service temporarily unavailable',
          retryAfter: 30,
        });
      }

      const mesBaseUrl = config.get('MES_API_BASE_URL');
      const subscriptionKey = config.get('MES_SUBSCRIPTION_KEY');

      if (!mesBaseUrl) {
        return res.status(503).json({ error: 'MES API not configured' });
      }

      // Strip /api/services prefix
      const path = req.params[0] || '';
      const targetUrl = `${mesBaseUrl}/${path}`;

      let lastError;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          const token = await azureAdTokenService.getToken();

          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

          const headers = {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          };
          if (subscriptionKey) {
            headers['Ocp-Apim-Subscription-Key'] = subscriptionKey;
          }

          const fetchOptions = {
            method: req.method,
            headers,
            signal: controller.signal,
          };

          if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
            fetchOptions.body = JSON.stringify(req.body);
          }

          const response = await fetch(targetUrl, fetchOptions);
          clearTimeout(timeout);

          // Reset circuit breaker on success
          consecutiveFailures = 0;

          // Forward response
          const contentType = response.headers.get('content-type');
          const body = contentType?.includes('json')
            ? await response.json()
            : await response.text();

          res.status(response.status);
          if (typeof body === 'object') {
            res.json(body);
          } else {
            res.send(body);
          }
          return;
        } catch (err) {
          lastError = err;
          if (attempt < MAX_RETRIES && this._isRetryable(err)) {
            await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * Math.pow(2, attempt)));
          }
        }
      }

      // All retries failed
      consecutiveFailures++;
      if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
        circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_RESET_MS;
        log.warn('MES proxy circuit breaker opened');
      }

      log.error({ err: lastError?.message }, 'MES proxy request failed');
      res.status(502).json({ error: 'MES API request failed', message: lastError?.message });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

// Helper on module scope
createMesProxyRoutes._isRetryable = function (err) {
  if (err.name === 'AbortError') {
    return false;
  }
  if (err.statusCode && err.statusCode >= 500) {
    return true;
  }
  return true; // network errors
};

module.exports = createMesProxyRoutes;
