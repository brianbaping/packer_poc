/**
 * Tests for StationCard component
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';

// Mock @packing/shared
vi.mock('@packing/shared', () => ({
  formatDateTime: vi.fn((d) => d || ''),
  formatStatus: vi.fn((s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown'),
}));

import StationCard from '../src/components/StationCard.jsx';

describe('StationCard', () => {
  const defaultStation = {
    stationId: 'WS-001',
    username: 'packer1',
    displayName: 'Packer One',
    status: 'active',
    itemsPacked: 42,
    boxesPacked: 5,
    itemsPerMinute: 1.25,
    needsHelp: false,
  };

  it('should be wrapped in React.memo', () => {
    // Verify the default export is a memoized component
    expect(StationCard.$$typeof).toBe(Symbol.for('react.memo'));
  });

  it('should render station info', () => {
    render(<StationCard station={defaultStation} rateTarget={1.0} />);

    expect(screen.getByText('Packer One')).toBeTruthy();
    expect(screen.getByText('WS-001')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.getByText('1.25')).toBeTruthy();
  });

  it('should display NEEDS HELP status when needsHelp is true', () => {
    const station = { ...defaultStation, needsHelp: true };
    render(<StationCard station={station} rateTarget={1.0} />);

    expect(screen.getByText('NEEDS HELP')).toBeTruthy();
  });

  it('should display formatted status when needsHelp is false', () => {
    render(<StationCard station={defaultStation} rateTarget={1.0} />);
    // formatStatus mock capitalizes first letter
    expect(screen.getByText('Active')).toBeTruthy();
  });

  it('should display items per minute with 2 decimal places', () => {
    const station = { ...defaultStation, itemsPerMinute: 2.1 };
    render(<StationCard station={station} rateTarget={1.0} />);
    expect(screen.getByText('2.10')).toBeTruthy();
  });

  it('should apply reduced opacity for offline stations', () => {
    const station = { ...defaultStation, status: 'offline' };
    const { container } = render(<StationCard station={station} rateTarget={1.0} />);
    const card = container.querySelector('.station-card');
    expect(card.style.opacity).toBe('0.6');
  });
});
