/**
 * Tests for useStaffingCalculator hook
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// Mock @packing/shared
vi.mock('@packing/shared', () => ({
  useLocalStorage: vi.fn((key, initial) => {
    const [value, setValue] = require('react').useState(initial);
    return [value, setValue];
  }),
}));

import { useStaffingCalculator } from '../src/hooks/useStaffingCalculator.js';

describe('useStaffingCalculator', () => {
  const mockToast = {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  };

  const mockStations = [
    { username: 'packer1', status: 'active', itemsPerMinute: 1.5 },
    { username: 'packer2', status: 'active', itemsPerMinute: 2.0 },
    { username: 'packer3', status: 'offline', itemsPerMinute: 0 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should start with default values', () => {
    const { result } = renderHook(() =>
      useStaffingCalculator({ stations: mockStations, toast: mockToast }),
    );

    expect(result.current.dailyItems).toBe('');
    expect(result.current.workHours).toBe('8');
    expect(result.current.staffingResults).toBeNull();
  });

  it('should calculate staffing with valid inputs', () => {
    const { result } = renderHook(() =>
      useStaffingCalculator({ stations: mockStations, toast: mockToast }),
    );

    act(() => {
      result.current.setDailyItems('1000');
    });

    act(() => {
      result.current.calculateStaffing();
    });

    expect(result.current.staffingResults).toBeTruthy();
    expect(result.current.staffingResults.totalPackers).toBe(2); // Only active
    expect(result.current.staffingResults.totalCapacity).toBeGreaterThan(0);
  });

  it('should report error when no active packers', () => {
    const { result } = renderHook(() =>
      useStaffingCalculator({ stations: [{ username: 'x', status: 'offline' }], toast: mockToast }),
    );

    act(() => {
      result.current.setDailyItems('1000');
    });

    act(() => {
      result.current.calculateStaffing();
    });

    expect(result.current.staffingResults?.error).toBeTruthy();
  });

  it('should not calculate with missing inputs', () => {
    const { result } = renderHook(() =>
      useStaffingCalculator({ stations: mockStations, toast: mockToast }),
    );

    act(() => {
      result.current.calculateStaffing();
    });

    expect(result.current.staffingResults).toBeNull();
  });

  it('should determine if target is achievable', () => {
    const { result } = renderHook(() =>
      useStaffingCalculator({ stations: mockStations, toast: mockToast }),
    );

    act(() => {
      // 2 packers at ~1.75 avg = ~840 items for 8 hours
      // Set low target so it is achievable
      result.current.setDailyItems('100');
    });

    act(() => {
      result.current.calculateStaffing();
    });

    expect(result.current.staffingResults.canComplete).toBe(true);
  });
});
