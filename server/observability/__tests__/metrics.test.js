'use strict';

const { describe, it, expect, vi, beforeEach } = require('vitest');

describe('metrics', () => {
  let metrics;

  beforeEach(() => {
    vi.resetModules();
    metrics = require('../metrics');
  });

  it('exports all expected metric instruments', () => {
    expect(metrics.httpRequestDuration).toBeDefined();
    expect(metrics.websocketConnectionsTotal).toBeDefined();
    expect(metrics.websocketEventsTotal).toBeDefined();
    expect(metrics.stationCountActive).toBeDefined();
    expect(metrics.boxesPackedTotal).toBeDefined();
    expect(metrics.itemsPackedTotal).toBeDefined();
    expect(metrics.dbQueryDuration).toBeDefined();
  });

  it('http_request_duration_ms histogram has method/route/status labels', () => {
    // Observe a value and check it does not throw
    expect(() => {
      metrics.httpRequestDuration.labels('GET', '/api/test', '200').observe(42);
    }).not.toThrow();
  });

  it('recordHttpRequest helper records a metric observation', () => {
    expect(() => {
      metrics.recordHttpRequest('POST', '/auth/login', 200, 150);
    }).not.toThrow();
  });

  it('metricsHandler returns 200 with text/plain content', async () => {
    const res = {
      set: vi.fn(),
      end: vi.fn(),
      status: vi.fn().mockReturnThis(),
    };
    await metrics.metricsHandler({}, res);
    expect(res.set).toHaveBeenCalledWith('Content-Type', expect.stringContaining('text'));
    expect(res.end).toHaveBeenCalled();
  });

  it('register contains default metrics', async () => {
    const output = await metrics.register.metrics();
    expect(typeof output).toBe('string');
    expect(output.length).toBeGreaterThan(0);
  });
});
