/**
 * useLocalStorage — React hook for localStorage with JSON serialization.
 *
 * @param {string} key - localStorage key
 * @param {*} initialValue - Default value when key is absent
 * @returns {[any, Function]} - Current value and setter
 */
import { useState, useEffect } from 'react';

export function useLocalStorage(key, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved !== null ? JSON.parse(saved) : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      // localStorage may be full or unavailable
      // eslint-disable-next-line no-console
      console.error(`Error saving to localStorage key "${key}":`, err);
    }
  }, [key, value]);

  return [value, setValue];
}
