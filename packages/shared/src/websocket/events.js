/**
 * WebSocket Event Constants
 *
 * Frozen constants for all Socket.IO event names used across
 * the packer application. These MUST match the backend handler names.
 */

/**
 * @typedef {Object} RegisterStationPayload
 * @property {string} stationId - Workstation identifier
 * @property {string} username - Packer username
 * @property {string} displayName - Packer display name
 */

/**
 * @typedef {Object} StationStatusPayload
 * @property {string} stationId - Workstation identifier
 * @property {string} status - Current status (active, maintenance, out-of-work)
 * @property {number} itemsPacked - Total items packed in session
 * @property {number} boxesPacked - Total boxes packed in session
 * @property {number} itemsPerMinute - Current packing rate
 */

/**
 * @typedef {Object} RequestHelpPayload
 * @property {string} stationId - Workstation identifier
 * @property {string} [message] - Optional help message
 */

/**
 * @typedef {Object} ClearHelpPayload
 * @property {string} stationId - Workstation identifier
 */

/**
 * @typedef {Object} MaintenancePayload
 * @property {string} stationId - Workstation identifier
 * @property {boolean} active - Whether maintenance mode is active
 */

/**
 * @typedef {Object} OutOfWorkPayload
 * @property {string} stationId - Workstation identifier
 * @property {boolean} active - Whether out-of-work mode is active
 */

/**
 * @typedef {Object} SupervisorMessagePayload
 * @property {string} targetUsername - Username of packer to message
 * @property {string} message - Message content
 */

/**
 * @typedef {Object} AcknowledgeMessagePayload
 * @property {string} stationId - Workstation identifier
 */

/**
 * @typedef {Object} StationState
 * @property {string} stationId
 * @property {string} username
 * @property {string} displayName
 * @property {string} status
 * @property {number} itemsPacked
 * @property {number} boxesPacked
 * @property {number} itemsPerMinute
 * @property {boolean} needsHelp
 * @property {string} [helpMessage]
 * @property {boolean} hasMessage
 * @property {string} [message]
 * @property {string} lastUpdate
 */

/** Client -> Server events */
export const REGISTER_STATION = 'register-station';
export const STATION_STATUS = 'station-status';
export const REQUEST_HELP = 'request-help';
export const CLEAR_HELP = 'clear-help';
export const MAINTENANCE = 'maintenance';
export const OUT_OF_WORK = 'out-of-work';
export const SUPERVISOR_MESSAGE = 'supervisor-message';
export const ACKNOWLEDGE_MESSAGE = 'acknowledge-message';
export const GET_ALL_STATIONS = 'get-all-stations';

/** Server -> Client events */
export const ALL_STATIONS = 'all-stations';
export const STATION_REGISTERED = 'station-registered';
export const MESSAGE_RECEIVED = 'message-received';
export const HELP_CLEARED = 'help-cleared';
export const ERROR = 'error';

/** All events as a frozen object */
export const WS_EVENTS = Object.freeze({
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
});
