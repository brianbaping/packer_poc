/**
 * usePackerSession — Manages packer login state, WebSocket registration,
 * help requests, status changes, and logout.
 */
import { useState, useEffect, useCallback } from 'react';
import {
  useAuth,
  useWebSocket,
  useToast,
  REGISTER_STATION,
  STATION_STATUS,
  REQUEST_HELP,
  CLEAR_HELP,
  MAINTENANCE,
  OUT_OF_WORK,
  SUPERVISOR_MESSAGE,
  MESSAGE_RECEIVED,
} from '@packing/shared';

export function usePackerSession() {
  const { user, logout: authLogout } = useAuth();
  const { connected, emit, on } = useWebSocket();
  const toast = useToast();

  const [stationId, setStationId] = useState('');
  const [isRegistered, setIsRegistered] = useState(false);
  const [isMaintenance, setIsMaintenance] = useState(false);
  const [isOutOfWork, setIsOutOfWork] = useState(false);
  const [messages, setMessages] = useState([]);

  // Session counters
  const [sessionItemsPacked, setSessionItemsPacked] = useState(0);
  const [sessionBoxesPacked, setSessionBoxesPacked] = useState(0);

  // Register station on WebSocket connect
  useEffect(() => {
    if (connected && user && stationId) {
      emit(REGISTER_STATION, {
        stationId,
        username: user.username,
        displayName: user.displayName || user.username,
      });
      setIsRegistered(true);
    }
  }, [connected, user, stationId, emit]);

  // Listen for supervisor messages
  useEffect(() => {
    const cleanup = on(MESSAGE_RECEIVED, (data) => {
      setMessages((prev) => [...prev, data]);
      const from = data.from || 'Supervisor';
      const msg = data.message || '';
      toast.info(`${from}: ${msg}`, 5000);
    });
    return cleanup;
  }, [on, toast]);

  // Emit station status when counters change
  useEffect(() => {
    if (connected && isRegistered && stationId) {
      emit(STATION_STATUS, {
        stationId,
        status: isMaintenance ? 'maintenance' : isOutOfWork ? 'out-of-work' : 'active',
        itemsPacked: sessionItemsPacked,
        boxesPacked: sessionBoxesPacked,
        itemsPerMinute: 0,
      });
    }
  }, [connected, isRegistered, stationId, sessionItemsPacked, sessionBoxesPacked, isMaintenance, isOutOfWork, emit]);

  // Emit maintenance changes
  const toggleMaintenance = useCallback(
    (active) => {
      setIsMaintenance(active);
      if (connected && stationId) {
        emit(MAINTENANCE, { stationId, active });
      }
    },
    [connected, stationId, emit],
  );

  // Emit out-of-work changes
  const toggleOutOfWork = useCallback(
    (active) => {
      setIsOutOfWork(active);
      if (connected && stationId) {
        emit(OUT_OF_WORK, { stationId, active });
      }
    },
    [connected, stationId, emit],
  );

  // Request help
  const requestHelp = useCallback(
    (message) => {
      if (connected && stationId) {
        emit(REQUEST_HELP, { stationId, message });
        toast.info('Help request sent');
      }
    },
    [connected, stationId, emit, toast],
  );

  // Clear help
  const clearHelp = useCallback(() => {
    if (connected && stationId) {
      emit(CLEAR_HELP, { stationId });
    }
  }, [connected, stationId, emit]);

  // Acknowledge message
  const acknowledgeMessage = useCallback(
    (index) => {
      setMessages((prev) => prev.filter((_, i) => i !== index));
    },
    [],
  );

  // Logout
  const logout = useCallback(async () => {
    setIsRegistered(false);
    setStationId('');
    setSessionItemsPacked(0);
    setSessionBoxesPacked(0);
    setIsMaintenance(false);
    setIsOutOfWork(false);
    setMessages([]);
    await authLogout();
  }, [authLogout]);

  return {
    user,
    stationId,
    setStationId,
    connected,
    isRegistered,
    isMaintenance,
    isOutOfWork,
    messages,
    sessionItemsPacked,
    setSessionItemsPacked,
    sessionBoxesPacked,
    setSessionBoxesPacked,
    toggleMaintenance,
    toggleOutOfWork,
    requestHelp,
    clearHelp,
    acknowledgeMessage,
    logout,
    toast,
  };
}
