/**
 * WebSocketClient - wraps socket.io-client for the packer application.
 *
 * Provides a single managed connection with auth, auto-reconnect,
 * and reconnect callback support.
 */
import { io } from 'socket.io-client';

export class WebSocketClient {
  /**
   * @param {string} url - Socket.IO server URL
   * @param {Object} [options] - Additional socket.io-client options
   */
  constructor(url, options = {}) {
    this._url = url;
    this._options = options;
    this._socket = null;
    this._onReconnectCallback = null;
  }

  /**
   * Establish a WebSocket connection with JWT auth.
   * @param {string} authToken - JWT access token
   * @returns {import('socket.io-client').Socket}
   */
  connect(authToken) {
    if (this._socket && this._socket.connected) {
      return this._socket;
    }

    this._socket = io(this._url, {
      auth: { token: authToken },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity,
      ...this._options,
    });

    this._socket.on('reconnect', () => {
      if (typeof this._onReconnectCallback === 'function') {
        this._onReconnectCallback(this._socket);
      }
    });

    return this._socket;
  }

  /**
   * Disconnect the socket.
   */
  disconnect() {
    if (this._socket) {
      this._socket.disconnect();
      this._socket = null;
    }
  }

  /**
   * Emit an event with optional data.
   * @param {string} event
   * @param {*} data
   */
  emit(event, data) {
    if (this._socket) {
      this._socket.emit(event, data);
    }
  }

  /**
   * Register an event handler.
   * @param {string} event
   * @param {Function} handler
   * @returns {Function} cleanup function
   */
  on(event, handler) {
    if (this._socket) {
      this._socket.on(event, handler);
    }
    return () => {
      if (this._socket) {
        this._socket.off(event, handler);
      }
    };
  }

  /**
   * Remove an event handler.
   * @param {string} event
   * @param {Function} handler
   */
  off(event, handler) {
    if (this._socket) {
      this._socket.off(event, handler);
    }
  }

  /**
   * Set a callback to be called on reconnect.
   * @param {Function} callback
   */
  set onReconnect(callback) {
    this._onReconnectCallback = callback;
  }

  /** @returns {boolean} */
  get connected() {
    return this._socket ? this._socket.connected : false;
  }

  /** @returns {import('socket.io-client').Socket|null} */
  get socket() {
    return this._socket;
  }
}
