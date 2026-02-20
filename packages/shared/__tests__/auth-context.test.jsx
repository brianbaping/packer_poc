/**
 * Tests for AuthContext
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../src/contexts/AuthContext.jsx';

// Mock the auth API
vi.mock('../src/api/auth.js', () => ({
  login: vi.fn(),
  refreshToken: vi.fn().mockRejectedValue(new Error('No session')),
  logout: vi.fn().mockResolvedValue(undefined),
}));

// Mock the client module
vi.mock('../src/api/client.js', () => ({
  setAccessToken: vi.fn(),
  setRefreshFunction: vi.fn(),
}));

function TestConsumer() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="is-authenticated">{String(auth.isAuthenticated)}</span>
      <span data-testid="loading">{String(auth.loading)}</span>
      <button onClick={() => auth.logout()} data-testid="logout-btn">Logout</button>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should provide auth state to children', async () => {
    await act(async () => {
      render(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>,
      );
    });

    // After mount + failed refresh, should be unauthenticated
    expect(screen.getByTestId('is-authenticated').textContent).toBe('false');
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('should throw when useAuth is used outside AuthProvider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(<TestConsumer />);
    }).toThrow('useAuth must be used within an AuthProvider');

    consoleSpy.mockRestore();
  });

  it('should clear tokens on logout', async () => {
    const { logout } = await import('../src/api/auth.js');

    let component;
    await act(async () => {
      component = render(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>,
      );
    });

    await act(async () => {
      screen.getByTestId('logout-btn').click();
    });

    expect(logout).toHaveBeenCalled();
    expect(screen.getByTestId('is-authenticated').textContent).toBe('false');
  });
});
