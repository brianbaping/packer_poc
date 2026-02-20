/**
 * Tests for useToast hook
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToast } from '../src/hooks/useToast.js';

describe('useToast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('should start with empty toasts', () => {
    const { result } = renderHook(() => useToast());
    expect(result.current.toasts).toEqual([]);
  });

  it('should add a toast', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.addToast('Hello', 'info', 0); // 0 duration = no auto-remove
    });

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.toasts[0].message).toBe('Hello');
    expect(result.current.toasts[0].type).toBe('info');
  });

  it('should remove toast by id', () => {
    const { result } = renderHook(() => useToast());
    let toastId;

    act(() => {
      toastId = result.current.addToast('Test', 'info', 0);
    });

    expect(result.current.toasts).toHaveLength(1);

    act(() => {
      result.current.removeToast(toastId);
    });

    expect(result.current.toasts).toHaveLength(0);
  });

  it('should auto-remove toast after duration', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.addToast('Temp', 'info', 3000);
    });

    expect(result.current.toasts).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(result.current.toasts).toHaveLength(0);
  });

  it('should provide convenience methods', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.success('Success!', 0);
      result.current.error('Error!', 0);
      result.current.warning('Warning!', 0);
      result.current.info('Info!', 0);
    });

    expect(result.current.toasts).toHaveLength(4);
    expect(result.current.toasts[0].type).toBe('success');
    expect(result.current.toasts[1].type).toBe('error');
    expect(result.current.toasts[2].type).toBe('warning');
    expect(result.current.toasts[3].type).toBe('info');
  });

  it('should clear all toasts', () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      result.current.addToast('One', 'info', 0);
      result.current.addToast('Two', 'info', 0);
    });

    expect(result.current.toasts).toHaveLength(2);

    act(() => {
      result.current.clearAll();
    });

    expect(result.current.toasts).toHaveLength(0);
  });
});
