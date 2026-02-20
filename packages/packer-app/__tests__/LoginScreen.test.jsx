/**
 * Tests for packer LoginScreen component
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mock @packing/shared
const mockLogin = vi.fn();
vi.mock('@packing/shared', () => ({
  useAuth: () => ({
    login: mockLogin,
    isAuthenticated: false,
    loading: false,
  }),
}));

import LoginScreen from '../src/components/LoginScreen.jsx';

describe('LoginScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render the login form', () => {
    render(<LoginScreen />);

    expect(screen.getByText('Packer Login')).toBeTruthy();
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByText('Login')).toBeTruthy();
  });

  it('should show error when username is empty', async () => {
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Password'), 'pass123');
    fireEvent.click(screen.getByText('Login'));

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Please enter your username')).toBeTruthy();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('should show error when password is empty', async () => {
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'testuser');
    fireEvent.click(screen.getByText('Login'));

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Please enter your password')).toBeTruthy();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('should call login with correct credentials', async () => {
    mockLogin.mockResolvedValueOnce({ accessToken: 'token', user: { username: 'testuser' } });
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'testuser');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('testuser', 'password123', undefined);
    });
  });

  it('should display login error message', async () => {
    mockLogin.mockRejectedValueOnce(new Error('Invalid credentials'));
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'testuser');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeTruthy();
    });
  });

  it('should include station ID when provided', async () => {
    mockLogin.mockResolvedValueOnce({ accessToken: 'token', user: {} });
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'testuser');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.type(screen.getByLabelText(/Station ID/), 'WS-001');
    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('testuser', 'password123', 'WS-001');
    });
  });
});
