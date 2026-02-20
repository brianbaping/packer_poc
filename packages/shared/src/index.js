/**
 * @packing/shared — Public API
 *
 * Re-exports all shared modules for consumption by packer-app and supervisor-app.
 */

// WebSocket
export {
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
} from './websocket/events.js';
export { WebSocketClient } from './websocket/client.js';

// API
export {
  loggedFetch,
  setAccessToken,
  getAccessToken,
  setRefreshFunction,
  configureAuth,
} from './api/client.js';
export { login, refreshToken, logout } from './api/auth.js';
export { ENDPOINTS } from './api/endpoints.js';

// Utils
export {
  formatDateTime,
  formatDuration,
  formatItemsPerMinute,
  formatStatus,
} from './utils/formatters.js';
export { validateBarcode, validateUsername, validateStation } from './utils/validators.js';

// Hooks
export { useToast } from './hooks/useToast.js';
export { useLocalStorage } from './hooks/useLocalStorage.js';

// Contexts
export { AuthProvider, useAuth } from './contexts/AuthContext.jsx';
export { WebSocketProvider, useWebSocket } from './contexts/WebSocketContext.jsx';

// Components
export { ErrorBoundary } from './components/ErrorBoundary.jsx';

// Error reporting
export { reportError, flushErrors } from './error-reporter.js';
