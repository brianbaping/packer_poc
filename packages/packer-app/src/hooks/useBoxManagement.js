/**
 * useBoxManagement — useReducer-based box state management.
 *
 * Actions: ADD_ITEM, REMOVE_ITEM, CLOSE_BOX, NEW_BOX, SET_BOXES, RESET
 */
import { useReducer, useCallback } from 'react';

/**
 * @typedef {Object} BoxState
 * @property {Array} currentBox - Items in the current open box
 * @property {Array} packedBoxes - Completed boxes
 * @property {number} nextBoxId - ID for the next box
 */

const initialState = {
  currentBox: [],
  packedBoxes: [],
  nextBoxId: 1,
};

function boxReducer(state, action) {
  switch (action.type) {
    case 'ADD_ITEM': {
      const { item, getItemKey } = action.payload;
      const itemKey = getItemKey ? getItemKey(item) : item.itemKey || item.line;
      const existingIdx = state.currentBox.findIndex(
        (b) => (getItemKey ? getItemKey(b) : b.itemKey || b.line) === itemKey,
      );

      if (existingIdx >= 0) {
        // Aggregate quantities
        const updated = state.currentBox.map((b, i) =>
          i === existingIdx
            ? { ...b, packedQuantity: (b.packedQuantity || 0) + (item.packedQuantity || 1) }
            : b,
        );
        return { ...state, currentBox: updated };
      }

      return {
        ...state,
        currentBox: [
          ...state.currentBox,
          { ...item, packedAt: new Date().toISOString() },
        ],
      };
    }

    case 'REMOVE_ITEM': {
      const { index } = action.payload;
      const newBox = [...state.currentBox];
      newBox.splice(index, 1);
      return { ...state, currentBox: newBox };
    }

    case 'CLOSE_BOX': {
      const { packageId, packagingCode, username } = action.payload;
      if (state.currentBox.length === 0) return state;

      const closedBox = {
        boxId: state.nextBoxId,
        packageId: packageId || '',
        packagingCode: packagingCode || '',
        cardboardId: packagingCode || '',
        shipStatus: 'Packed',
        items: [...state.currentBox],
        weight: state.currentBox.reduce((sum, i) => sum + (i.estimatedWeight || 0), 0),
        packedAt: new Date().toISOString(),
        packedBy: username || '',
      };

      return {
        ...state,
        currentBox: [],
        packedBoxes: [...state.packedBoxes, closedBox],
        nextBoxId: state.nextBoxId + 1,
      };
    }

    case 'NEW_BOX': {
      return { ...state, currentBox: [] };
    }

    case 'SET_BOXES': {
      return {
        ...state,
        packedBoxes: action.payload.boxes,
        nextBoxId: action.payload.nextBoxId || state.nextBoxId,
      };
    }

    case 'RESET': {
      return { ...initialState };
    }

    default:
      return state;
  }
}

export function useBoxManagement() {
  const [state, dispatch] = useReducer(boxReducer, initialState);

  const addItem = useCallback((item, getItemKey) => {
    dispatch({ type: 'ADD_ITEM', payload: { item, getItemKey } });
  }, []);

  const removeItem = useCallback((index) => {
    dispatch({ type: 'REMOVE_ITEM', payload: { index } });
  }, []);

  const closeBox = useCallback((payload) => {
    dispatch({ type: 'CLOSE_BOX', payload });
  }, []);

  const newBox = useCallback(() => {
    dispatch({ type: 'NEW_BOX' });
  }, []);

  const setBoxes = useCallback((boxes, nextBoxId) => {
    dispatch({ type: 'SET_BOXES', payload: { boxes, nextBoxId } });
  }, []);

  const reset = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  return {
    currentBox: state.currentBox,
    packedBoxes: state.packedBoxes,
    nextBoxId: state.nextBoxId,
    addItem,
    removeItem,
    closeBox,
    newBox,
    setBoxes,
    reset,
  };
}

// Export reducer for testing
export { boxReducer, initialState };
