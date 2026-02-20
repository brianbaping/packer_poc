/**
 * WebSocketContext — React context for a single WebSocket connection per app.
 *
 * Creates one WebSocketClient that auto-connects when the user is authenticated,
 * and provides emit/on/off helpers to children.
 */
import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { WebSocketClient } from '../websocket/client.js';
import { useAuth } from './AuthContext.jsx';
import { REGISTER_STATION } from '../websocket/events.js';

const WebSocketContext = createContext(null);

/**
 * @param {Object} props
 * @param {string} props.url - WebSocket server URL
 * @param {React.ReactNode} props.children
 * @param {Object} [props.socketOptions] - Extra socket.io options
 */
export function WebSocketProvider({ url, children, socketOptions = {} }) {
  const { accessToken, isAuthenticated } = useAuth();
  const clientRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [registrationData, setRegistrationData] = useState(null);

  // Create the client once
  useEffect(() => {
    if (!clientRef.current) {
      clientRef.current = new WebSocketClient(url, socketOptions);
    }
  }, [url, socketOptions]);

  // Connect/disconnect based on auth state
  useEffect(() => {
    const client = clientRef.current;
    if (!client) return;

    if (isAuthenticated && accessToken) {
      const socket = client.connect(accessToken);

      const handleConnect = () => setConnected(true);
      const handleDisconnect = () => setConnected(false);

      socket.on('connect', handleConnect);
      socket.on('disconnect', handleDisconnect);

      // Auto re-register on reconnect
      client.onReconnect = () => {
        setConnected(true);
        if (registrationData) {
          client.emit(REGISTER_STATION, registrationData);
        }
      };

      if (socket.connected) {
        setConnected(true);
      }

      return () => {
        socket.off('connect', handleConnect);
        socket.off('disconnect', handleDisconnect);
      };
    } else {
      client.disconnect();
      setConnected(false);
    }
  }, [isAuthenticated, accessToken, registrationData]);

  const emit = useCallback((event, data) => {
    clientRef.current?.emit(event, data);
    // Track registration for auto re-register
    if (event === REGISTER_STATION) {
      setRegistrationData(data);
    }
  }, []);

  const on = useCallback((event, handler) => {
    return clientRef.current?.on(event, handler) || (() => {});
  }, []);

  const off = useCallback((event, handler) => {
    clientRef.current?.off(event, handler);
  }, []);

  const value = useMemo(
    () => ({
      connected,
      emit,
      on,
      off,
      client: clientRef.current,
    }),
    [connected, emit, on, off],
  );

  return (
    <WebSocketContext.Provider value={value}>
      {children}
    </WebSocketContext.Provider>
  );
}

export function useWebSocket() {
  const context = useContext(WebSocketContext);
  if (!context) {
    throw new Error('useWebSocket must be used within a WebSocketProvider');
  }
  return context;
}
