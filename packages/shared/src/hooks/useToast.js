/**
 * useToast — React hook for toast notification state management.
 *
 * Returns { toasts, addToast, removeToast, clearAll } plus convenience
 * methods success / error / warning / info.
 */
import { useState, useCallback } from 'react';

let toastIdCounter = 0;

export function useToast() {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'info', duration = 3000) => {
    const id = ++toastIdCounter;
    const toast = { id, message, type };

    setToasts((prev) => [...prev, toast]);

    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }

    return id;
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setToasts([]);
  }, []);

  const success = useCallback(
    (message, duration) => addToast(message, 'success', duration),
    [addToast],
  );

  const error = useCallback(
    (message, duration) => addToast(message, 'error', duration),
    [addToast],
  );

  const warning = useCallback(
    (message, duration) => addToast(message, 'warning', duration),
    [addToast],
  );

  const info = useCallback(
    (message, duration) => addToast(message, 'info', duration),
    [addToast],
  );

  return {
    toasts,
    addToast,
    removeToast,
    clearAll,
    success,
    error,
    warning,
    info,
  };
}
