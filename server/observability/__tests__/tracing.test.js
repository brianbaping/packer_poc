'use strict';

const { describe, it, expect, vi, beforeEach, afterEach } = require('vitest');

describe('tracing', () => {
  let originalEndpoint;

  beforeEach(() => {
    originalEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    vi.resetModules();
  });

  afterEach(() => {
    if (originalEndpoint !== undefined) {
      process.env.OTEL_EXPORTER_OTLP_ENDPOINT = originalEndpoint;
    } else {
      delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    }
    vi.restoreAllMocks();
  });

  it('initTracing does not throw when OTEL_EXPORTER_OTLP_ENDPOINT is unset', () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    const { initTracing } = require('../tracing');
    expect(() => initTracing()).not.toThrow();
  });

  it('shutdownTracing resolves without error when tracing is not initialized', async () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    const { shutdownTracing } = require('../tracing');
    await expect(shutdownTracing()).resolves.toBeUndefined();
  });
});
