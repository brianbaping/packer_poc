/**
 * Tests for loggedFetch API client
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  loggedFetch,
  setAccessToken,
  getAccessToken,
  setRefreshFunction,
} from '../src/api/client.js';

describe('loggedFetch', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    globalThis.performance = { now: vi.fn().mockReturnValue(0) };
    setAccessToken(null);
    setRefreshFunction(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should make a fetch request with auth token', async () => {
    setAccessToken('test-token');
    fetchMock.mockResolvedValueOnce({ status: 200, ok: true });

    await loggedFetch('/api/test');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/test',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      })
    );
  });

  it('should retry on 503 status', async () => {
    fetchMock
      .mockResolvedValueOnce({ status: 503, ok: false })
      .mockResolvedValueOnce({ status: 503, ok: false })
      .mockResolvedValueOnce({ status: 200, ok: true });

    const result = await loggedFetch('/api/test');

    expect(result.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('should retry on 500 status', async () => {
    fetchMock
      .mockResolvedValueOnce({ status: 500, ok: false })
      .mockResolvedValueOnce({ status: 200, ok: true });

    const result = await loggedFetch('/api/test');

    expect(result.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('should retry on network errors', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockResolvedValueOnce({ status: 200, ok: true });

    const result = await loggedFetch('/api/test');

    expect(result.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('should throw after exhausting retries on network error', async () => {
    fetchMock.mockRejectedValue(new Error('Network Error'));

    await expect(loggedFetch('/api/test')).rejects.toThrow('Network Error');
    expect(fetchMock).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it('should call refresh function on 401 and retry', async () => {
    setAccessToken('old-token');
    const refreshFn = vi.fn().mockResolvedValue('new-token');
    setRefreshFunction(refreshFn);

    fetchMock
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({ status: 200, ok: true });

    const result = await loggedFetch('/api/test');

    expect(refreshFn).toHaveBeenCalledOnce();
    expect(result.status).toBe(200);
    expect(getAccessToken()).toBe('new-token');
  });

  it('should return 401 if refresh fails', async () => {
    setAccessToken('old-token');
    const refreshFn = vi.fn().mockRejectedValue(new Error('Refresh failed'));
    setRefreshFunction(refreshFn);

    fetchMock.mockResolvedValueOnce({ status: 401, ok: false });

    const result = await loggedFetch('/api/test');

    expect(result.status).toBe(401);
  });

  it('should not inject auth header when no token is set', async () => {
    fetchMock.mockResolvedValueOnce({ status: 200, ok: true });

    await loggedFetch('/api/test');

    const callHeaders = fetchMock.mock.calls[0][1].headers;
    expect(callHeaders.Authorization).toBeUndefined();
  });
});
