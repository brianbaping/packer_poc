/**
 * Tests for supervisor LoginScreen component
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockLogin = vi.fn();

vi.mock('@packing/shared', () => ({
  useAuth: () => ({
    login: mockLogin,
    isAuthenticated: false,
    loading: false,
  }),
}));

import LoginScreen from '../src/components/LoginScreen.jsx';

describe('Supervisor LoginScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render the supervisor login form', () => {
    render(<LoginScreen />);

    expect(screen.getByText('Supervisor Login')).toBeTruthy();
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('should validate empty username', async () => {
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Password'), 'pass');
    fireEvent.click(screen.getByText('Login'));

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Please enter your username')).toBeTruthy();
  });

  it('should call login on submit', async () => {
    mockLogin.mockResolvedValueOnce({});
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'supervisor1');
    await userEvent.type(screen.getByLabelText('Password'), 'pass123');
    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('supervisor1', 'pass123');
    });
  });

  it('should display errors from failed login', async () => {
    mockLogin.mockRejectedValueOnce(new Error('Access denied'));
    render(<LoginScreen />);

    await userEvent.type(screen.getByLabelText('Username'), 'supervisor1');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    fireEvent.click(screen.getByText('Login'));

    await waitFor(() => {
      expect(screen.getByText('Access denied')).toBeTruthy();
    });
  });
});
