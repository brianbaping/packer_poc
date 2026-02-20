/**
 * Tests for WebSocket event constants
 */
import { describe, it, expect } from 'vitest';
import {
  WS_EVENTS,
  REGISTER_STATION,
  STATION_STATUS,
  REQUEST_HELP,
  CLEAR_HELP,
  MAINTENANCE,
  OUT_OF_WORK,
  SUPERVISOR_MESSAGE,
  ACKNOWLEDGE_MESSAGE,
  GET_ALL_STATIONS,
  ALL_STATIONS,
  STATION_REGISTERED,
  MESSAGE_RECEIVED,
  HELP_CLEARED,
  ERROR,
} from '../src/websocket/events.js';

describe('WebSocket event constants', () => {
  it('should export all client-to-server event strings', () => {
    expect(REGISTER_STATION).toBe('register-station');
    expect(STATION_STATUS).toBe('station-status');
    expect(REQUEST_HELP).toBe('request-help');
    expect(CLEAR_HELP).toBe('clear-help');
    expect(MAINTENANCE).toBe('maintenance');
    expect(OUT_OF_WORK).toBe('out-of-work');
    expect(SUPERVISOR_MESSAGE).toBe('supervisor-message');
    expect(ACKNOWLEDGE_MESSAGE).toBe('acknowledge-message');
    expect(GET_ALL_STATIONS).toBe('get-all-stations');
  });

  it('should export all server-to-client event strings', () => {
    expect(ALL_STATIONS).toBe('all-stations');
    expect(STATION_REGISTERED).toBe('station-registered');
    expect(MESSAGE_RECEIVED).toBe('message-received');
    expect(HELP_CLEARED).toBe('help-cleared');
    expect(ERROR).toBe('error');
  });

  it('should export WS_EVENTS as a frozen object', () => {
    expect(Object.isFrozen(WS_EVENTS)).toBe(true);
    expect(WS_EVENTS.REGISTER_STATION).toBe('register-station');
    expect(WS_EVENTS.ALL_STATIONS).toBe('all-stations');
  });

  it('should not allow modification of WS_EVENTS', () => {
    expect(() => {
      WS_EVENTS.NEW_EVENT = 'new-event';
    }).toThrow();
  });

  it('should have matching values between named exports and WS_EVENTS object', () => {
    expect(WS_EVENTS.REGISTER_STATION).toBe(REGISTER_STATION);
    expect(WS_EVENTS.STATION_STATUS).toBe(STATION_STATUS);
    expect(WS_EVENTS.REQUEST_HELP).toBe(REQUEST_HELP);
    expect(WS_EVENTS.CLEAR_HELP).toBe(CLEAR_HELP);
    expect(WS_EVENTS.MAINTENANCE).toBe(MAINTENANCE);
    expect(WS_EVENTS.OUT_OF_WORK).toBe(OUT_OF_WORK);
    expect(WS_EVENTS.SUPERVISOR_MESSAGE).toBe(SUPERVISOR_MESSAGE);
    expect(WS_EVENTS.GET_ALL_STATIONS).toBe(GET_ALL_STATIONS);
    expect(WS_EVENTS.ALL_STATIONS).toBe(ALL_STATIONS);
    expect(WS_EVENTS.ERROR).toBe(ERROR);
  });
});
