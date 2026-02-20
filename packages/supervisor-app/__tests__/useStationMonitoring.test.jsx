/**
 * Tests for useStationMonitoring hook
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mockEmit = vi.fn();
const mockOn = vi.fn();

// Mock @packing/shared
vi.mock('@packing/shared', () => ({
  useWebSocket: () => ({
    connected: true,
    emit: mockEmit,
    on: mockOn,
  }),
  ALL_STATIONS: 'all-stations',
  GET_ALL_STATIONS: 'get-all-stations',
}));

import { useStationMonitoring } from '../src/hooks/useStationMonitoring.js';

describe('useStationMonitoring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mock: on returns a cleanup function
    mockOn.mockReturnValue(() => {});
  });

  it('should start with empty stations', () => {
    const { result } = renderHook(() => useStationMonitoring());
    expect(result.current.stations).toEqual([]);
  });

  it('should subscribe to all-stations event', () => {
    renderHook(() => useStationMonitoring());

    const allStationsCalls = mockOn.mock.calls.filter(
      ([event]) => event === 'all-stations',
    );
    expect(allStationsCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('should request initial station list on connect', () => {
    renderHook(() => useStationMonitoring());

    const getAllCalls = mockEmit.mock.calls.filter(
      ([event]) => event === 'get-all-stations',
    );
    expect(getAllCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('should update stations when all-stations event fires', () => {
    let handler;
    mockOn.mockImplementation((event, fn) => {
      if (event === 'all-stations') {
        handler = fn;
      }
      return () => {};
    });

    const { result } = renderHook(() => useStationMonitoring());

    const stationData = [
      { stationId: 'WS-001', username: 'packer1', itemsPacked: 10 },
      { stationId: 'WS-002', username: 'packer2', itemsPacked: 20 },
    ];

    act(() => {
      handler(stationData);
    });

    expect(result.current.stations).toHaveLength(2);
    expect(result.current.stations[0].stationId).toBe('WS-001');
    expect(result.current.stations[1].itemsPacked).toBe(20);
  });

  it('should emit get-all-stations on refreshStations', () => {
    const { result } = renderHook(() => useStationMonitoring());

    mockEmit.mockClear();

    act(() => {
      result.current.refreshStations();
    });

    expect(mockEmit).toHaveBeenCalledWith('get-all-stations');
  });
});
