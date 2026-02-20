/**
 * WebSocket client helper for integration tests.
 *
 * Wraps socket.io-client to provide a convenient test interface
 * for connecting, emitting events, and awaiting responses.
 */

import { io as ioClient } from 'socket.io-client';

/**
 * Creates a connected Socket.IO test client.
 *
 * @param {string} baseUrl - The server base URL (http://localhost:PORT)
 * @param {string} accessToken - JWT access token for authentication
 * @param {object} [options] - Additional socket.io-client options
 * @returns {Promise<import('socket.io-client').Socket>}
 */
export function createSocketClient(baseUrl, accessToken, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: { token: accessToken },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 5000,
      ...options,
    });

    const timeout = setTimeout(() => {
      socket.disconnect();
      reject(new Error('WebSocket connection timed out after 5000ms'));
    }, 5000);

    socket.on('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timeout);
      reject(new Error(`WebSocket connection error: ${err.message}`));
    });
  });
}

/**
 * Emits an event and waits for a specific response event.
 *
 * @param {import('socket.io-client').Socket} socket
 * @param {string} emitEvent - Event name to emit
 * @param {object} emitData - Data to send with the event
 * @param {string} responseEvent - Event name to wait for
 * @param {number} [timeoutMs=5000] - Timeout in milliseconds
 * @returns {Promise<any>} The data received with the response event
 */
export function emitAndWait(socket, emitEvent, emitData, responseEvent, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(responseEvent);
      reject(new Error(`Timed out waiting for "${responseEvent}" after ${timeoutMs}ms`));
    }, timeoutMs);

    socket.once(responseEvent, (data) => {
      clearTimeout(timeout);
      resolve(data);
    });

    socket.emit(emitEvent, emitData);
  });
}

/**
 * Waits for a specific event to be received.
 *
 * @param {import('socket.io-client').Socket} socket
 * @param {string} event - Event name to wait for
 * @param {number} [timeoutMs=5000] - Timeout in milliseconds
 * @returns {Promise<any>} The data received with the event
 */
export function waitForEvent(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event);
      reject(new Error(`Timed out waiting for "${event}" after ${timeoutMs}ms`));
    }, timeoutMs);

    socket.once(event, (data) => {
      clearTimeout(timeout);
      resolve(data);
    });
  });
}

/**
 * Disconnects a socket and waits for the disconnect event.
 *
 * @param {import('socket.io-client').Socket} socket
 * @returns {Promise<void>}
 */
export async function disconnectSocket(socket) {
  if (!socket || !socket.connected) {
    return;
  }

  return new Promise((resolve) => {
    socket.on('disconnect', () => resolve());
    socket.disconnect();
  });
}
