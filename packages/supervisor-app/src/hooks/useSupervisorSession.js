/**
 * useSupervisorSession — Supervisor login/logout via AuthContext + WebSocket.
 */
import { useCallback } from 'react';
import {
  useAuth,
  useWebSocket,
  useToast,
  REGISTER_STATION,
  SUPERVISOR_MESSAGE,
  CLEAR_HELP,
} from '@packing/shared';

export function useSupervisorSession() {
  const auth = useAuth();
  const ws = useWebSocket();
  const toast = useToast();

  const sendMessage = useCallback(
    (targetUsername, message) => {
      if (!targetUsername || !message.trim()) return false;
      ws.emit(SUPERVISOR_MESSAGE, {
        targetUsername,
        message,
      });
      toast.success(`Message sent to ${targetUsername}`);
      return true;
    },
    [ws, toast],
  );

  const clearHelp = useCallback(
    (stationId) => {
      ws.emit(CLEAR_HELP, { stationId });
    },
    [ws],
  );

  const logout = useCallback(async () => {
    await auth.logout();
  }, [auth]);

  return {
    user: auth.user,
    isAuthenticated: auth.isAuthenticated,
    connected: ws.connected,
    sendMessage,
    clearHelp,
    logout,
    toast,
  };
}
