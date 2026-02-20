/**
 * Tests for usePackerSession hook — verifies WebSocket register-station is called
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockEmit = vi.fn();
const mockOn = vi.fn().mockReturnValue(() => {});
const mockLogout = vi.fn().mockResolvedValue(undefined);

// Mock @packing/shared
vi.mock('@packing/shared', () => ({
  useAuth: () => ({
    user: { username: 'test-packer', displayName: 'Test Packer' },
    logout: mockLogout,
  }),
  useWebSocket: () => ({
    connected: true,
    emit: mockEmit,
    on: mockOn,
  }),
  useToast: () => ({
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    toasts: [],
    addToast: vi.fn(),
    removeToast: vi.fn(),
    clearAll: vi.fn(),
  }),
  REGISTER_STATION: 'register-station',
  STATION_STATUS: 'station-status',
  REQUEST_HELP: 'request-help',
  CLEAR_HELP: 'clear-help',
  MAINTENANCE: 'maintenance',
  OUT_OF_WORK: 'out-of-work',
  SUPERVISOR_MESSAGE: 'supervisor-message',
  MESSAGE_RECEIVED: 'message-received',
}));

import { renderHook, act } from '@testing-library/react';
import { usePackerSession } from '../src/hooks/usePackerSession.js';

describe('usePackerSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should not register station until stationId is set', () => {
    const { result } = renderHook(() => usePackerSession());

    expect(result.current.isRegistered).toBe(false);
    // register-station should not have been emitted without stationId
    const registerCalls = mockEmit.mock.calls.filter(
      ([event]) => event === 'register-station',
    );
    expect(registerCalls).toHaveLength(0);
  });

  it('should emit register-station when stationId is set and connected', () => {
    const { result } = renderHook(() => usePackerSession());

    act(() => {
      result.current.setStationId('WS-001');
    });

    // After setting stationId, register-station should have been emitted
    const registerCalls = mockEmit.mock.calls.filter(
      ([event]) => event === 'register-station',
    );
    expect(registerCalls.length).toBeGreaterThanOrEqual(1);
    expect(registerCalls[0][1]).toEqual(
      expect.objectContaining({
        stationId: 'WS-001',
        username: 'test-packer',
      }),
    );
    expect(result.current.isRegistered).toBe(true);
  });

  it('should emit request-help when requestHelp is called', () => {
    const { result } = renderHook(() => usePackerSession());

    act(() => {
      result.current.setStationId('WS-001');
    });

    act(() => {
      result.current.requestHelp('Need assistance');
    });

    const helpCalls = mockEmit.mock.calls.filter(
      ([event]) => event === 'request-help',
    );
    expect(helpCalls.length).toBeGreaterThanOrEqual(1);
    expect(helpCalls[0][1]).toEqual(
      expect.objectContaining({
        stationId: 'WS-001',
        message: 'Need assistance',
      }),
    );
  });

  it('should call authLogout on logout', async () => {
    const { result } = renderHook(() => usePackerSession());

    await act(async () => {
      await result.current.logout();
    });

    expect(mockLogout).toHaveBeenCalledOnce();
  });

  it('should subscribe to MESSAGE_RECEIVED', () => {
    renderHook(() => usePackerSession());

    const messageReceivedCalls = mockOn.mock.calls.filter(
      ([event]) => event === 'message-received',
    );
    expect(messageReceivedCalls.length).toBeGreaterThanOrEqual(1);
  });
});
