/**
 * Tests for useBoxManagement (useReducer-based)
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBoxManagement, boxReducer, initialState } from '../src/hooks/useBoxManagement.js';

describe('boxReducer', () => {
  it('should return initial state', () => {
    expect(initialState).toEqual({
      currentBox: [],
      packedBoxes: [],
      nextBoxId: 1,
    });
  });

  it('should handle ADD_ITEM action', () => {
    const item = { line: '1-1-1', itemNumber: 'A001', packedQuantity: 1 };
    const state = boxReducer(initialState, {
      type: 'ADD_ITEM',
      payload: { item, getItemKey: (i) => i.line },
    });

    expect(state.currentBox).toHaveLength(1);
    expect(state.currentBox[0].itemNumber).toBe('A001');
    expect(state.currentBox[0].packedAt).toBeTruthy();
  });

  it('should aggregate quantities when ADD_ITEM for same line', () => {
    const item1 = { line: '1-1-1', itemNumber: 'A001', packedQuantity: 2 };
    const item2 = { line: '1-1-1', itemNumber: 'A001', packedQuantity: 3 };

    let state = boxReducer(initialState, {
      type: 'ADD_ITEM',
      payload: { item: item1, getItemKey: (i) => i.line },
    });
    state = boxReducer(state, {
      type: 'ADD_ITEM',
      payload: { item: item2, getItemKey: (i) => i.line },
    });

    expect(state.currentBox).toHaveLength(1);
    expect(state.currentBox[0].packedQuantity).toBe(5);
  });

  it('should handle REMOVE_ITEM action', () => {
    const state = {
      ...initialState,
      currentBox: [
        { line: '1-1-1', itemNumber: 'A001' },
        { line: '2-1-1', itemNumber: 'A002' },
      ],
    };

    const newState = boxReducer(state, {
      type: 'REMOVE_ITEM',
      payload: { index: 0 },
    });

    expect(newState.currentBox).toHaveLength(1);
    expect(newState.currentBox[0].itemNumber).toBe('A002');
  });

  it('should handle CLOSE_BOX action', () => {
    const state = {
      ...initialState,
      currentBox: [
        { line: '1-1-1', itemNumber: 'A001', estimatedWeight: 2.5 },
        { line: '2-1-1', itemNumber: 'A002', estimatedWeight: 1.5 },
      ],
    };

    const newState = boxReducer(state, {
      type: 'CLOSE_BOX',
      payload: { packageId: 'PKG-001', packagingCode: 'BOX-A', username: 'packer1' },
    });

    expect(newState.currentBox).toHaveLength(0);
    expect(newState.packedBoxes).toHaveLength(1);
    expect(newState.packedBoxes[0].boxId).toBe(1);
    expect(newState.packedBoxes[0].packageId).toBe('PKG-001');
    expect(newState.packedBoxes[0].items).toHaveLength(2);
    expect(newState.packedBoxes[0].weight).toBe(4);
    expect(newState.packedBoxes[0].packedBy).toBe('packer1');
    expect(newState.nextBoxId).toBe(2);
  });

  it('should not close an empty box', () => {
    const newState = boxReducer(initialState, {
      type: 'CLOSE_BOX',
      payload: { packageId: 'PKG-001' },
    });

    expect(newState.packedBoxes).toHaveLength(0);
    expect(newState.nextBoxId).toBe(1);
  });

  it('should handle RESET action', () => {
    const state = {
      currentBox: [{ line: '1-1-1' }],
      packedBoxes: [{ boxId: 1 }],
      nextBoxId: 5,
    };

    const newState = boxReducer(state, { type: 'RESET' });
    expect(newState).toEqual(initialState);
  });
});

describe('useBoxManagement hook', () => {
  it('should start with empty state', () => {
    const { result } = renderHook(() => useBoxManagement());

    expect(result.current.currentBox).toEqual([]);
    expect(result.current.packedBoxes).toEqual([]);
    expect(result.current.nextBoxId).toBe(1);
  });

  it('should add and close box via hook methods', () => {
    const { result } = renderHook(() => useBoxManagement());

    act(() => {
      result.current.addItem({ line: '1-1-1', itemNumber: 'A001', packedQuantity: 1 });
    });

    expect(result.current.currentBox).toHaveLength(1);

    act(() => {
      result.current.closeBox({ packageId: 'PKG-001', packagingCode: 'BOX-A', username: 'tester' });
    });

    expect(result.current.currentBox).toHaveLength(0);
    expect(result.current.packedBoxes).toHaveLength(1);
    expect(result.current.nextBoxId).toBe(2);
  });

  it('should reset all state', () => {
    const { result } = renderHook(() => useBoxManagement());

    act(() => {
      result.current.addItem({ line: '1-1-1', packedQuantity: 1 });
      result.current.closeBox({ packageId: 'PKG-001' });
    });

    expect(result.current.packedBoxes).toHaveLength(1);

    act(() => {
      result.current.reset();
    });

    expect(result.current.currentBox).toEqual([]);
    expect(result.current.packedBoxes).toEqual([]);
    expect(result.current.nextBoxId).toBe(1);
  });
});
