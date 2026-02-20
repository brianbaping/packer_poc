/**
 * Tests for error-reporter batching
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  reportError,
  flushErrors,
  _resetForTesting,
  _getQueueLength,
} from '../src/error-reporter.js';

describe('error-reporter', () => {
  let fetchMock;

  beforeEach(() => {
    _resetForTesting();
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    _resetForTesting();
    vi.restoreAllMocks();
  });

  it('should queue errors without immediately sending', () => {
    reportError({ errorMessage: 'test error 1' });
    // Should be queued, not yet sent (timer pending)
    expect(_getQueueLength()).toBe(1);
  });

  it('should flush when batch size is reached', () => {
    for (let i = 0; i < 5; i++) {
      reportError({ errorMessage: `error ${i}` });
    }

    // Batch of 5 should trigger immediate flush
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(_getQueueLength()).toBe(0);
  });

  it('should send errors on manual flush', () => {
    reportError({ errorMessage: 'error 1' });
    reportError({ errorMessage: 'error 2' });

    expect(fetchMock).not.toHaveBeenCalled();

    flushErrors();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(_getQueueLength()).toBe(0);
  });

  it('should include error metadata in the POST', () => {
    reportError({
      errorMessage: 'Test',
      stackTrace: 'at line 1',
      component: 'TestComponent',
      stationId: 'WS-01',
      username: 'tester',
    });

    flushErrors();

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.errorMessage).toBe('Test');
    expect(body.stackTrace).toBe('at line 1');
    expect(body.component).toBe('TestComponent');
    expect(body.stationId).toBe('WS-01');
    expect(body.username).toBe('tester');
    expect(body.timestamp).toBeTruthy();
  });

  it('should not flush when queue is empty', () => {
    flushErrors();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should not re-queue on fetch failure', () => {
    fetchMock.mockRejectedValue(new Error('Network Error'));

    reportError({ errorMessage: 'error 1' });
    flushErrors();

    // The error should have been attempted and discarded, not re-queued
    expect(_getQueueLength()).toBe(0);
  });
});
