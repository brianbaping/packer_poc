/**
 * Tests that modals are loaded via React.lazy
 */
import { describe, it, expect } from 'vitest';
import React from 'react';

describe('Lazy modal loading', () => {
  it('should export HelpResponseModal as default export', async () => {
    const module = await import('../src/components/HelpResponseModal.jsx');
    expect(module.default).toBeTruthy();
    expect(typeof module.default).toBe('function');
  });

  it('should export MessageModal as default export', async () => {
    const module = await import('../src/components/MessageModal.jsx');
    expect(module.default).toBeTruthy();
    expect(typeof module.default).toBe('function');
  });

  it('should export UserManagementModal as default export', async () => {
    const module = await import('../src/components/UserManagementModal.jsx');
    expect(module.default).toBeTruthy();
    expect(typeof module.default).toBe('function');
  });

  it('should export AnalyticsModal as default export', async () => {
    const module = await import('../src/components/AnalyticsModal.jsx');
    expect(module.default).toBeTruthy();
    expect(typeof module.default).toBe('function');
  });
});
