'use strict';

/**
 * Notification Service
 *
 * Firebase Cloud Messaging HTTP v1 API.
 * Retry with exponential backoff. Dead letter persistence on final failure.
 * All messages are data-only (no notification field) for background processing.
 */

const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'notification' });

const MAX_RETRIES = 3;
const BACKOFF_DELAYS = [1000, 2000, 4000]; // ms

class NotificationService {
  /**
   * @param {Object} fcmTokenService - FcmTokenService instance
   * @param {Object} activityRepository - ActivityRepository instance (for dead letters)
   */
  constructor(fcmTokenService, activityRepository) {
    this._fcmTokenService = fcmTokenService;
    this._activityRepo = activityRepository;
  }

  /**
   * Send a data-only FCM message to a topic.
   * @param {string} topic
   * @param {Object} payload - key/value data payload
   * @returns {Promise<boolean>}
   */
  async sendToTopic(topic, payload) {
    const message = {
      message: {
        topic,
        data: this._normalizePayload(payload),
      },
    };
    return this._sendWithRetry(message, { topic, payload });
  }

  /**
   * Send a data-only FCM message to a specific device token.
   * @param {string} deviceToken
   * @param {Object} payload - key/value data payload
   * @returns {Promise<boolean>}
   */
  async sendToToken(deviceToken, payload) {
    const message = {
      message: {
        token: deviceToken,
        data: this._normalizePayload(payload),
      },
    };
    return this._sendWithRetry(message, { token: deviceToken, payload });
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * @private
   */
  async _sendWithRetry(message, meta) {
    let lastError;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const accessToken = await this._fcmTokenService.getAccessToken();
        const projectId = this._fcmTokenService.projectId;
        const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(message),
        });

        if (response.ok) {
          log.info({ meta }, 'FCM message sent');
          return true;
        }

        const text = await response.text();
        lastError = new Error(`FCM send failed (${response.status}): ${text}`);
        lastError.statusCode = response.status;

        // Only retry on 5xx
        if (response.status < 500) {
          break;
        }
      } catch (err) {
        lastError = err;
      }

      // Wait before retry
      if (attempt < MAX_RETRIES - 1) {
        await this._sleep(BACKOFF_DELAYS[attempt] || 4000);
      }
    }

    // Dead letter persistence
    log.error({ err: lastError?.message, meta }, 'FCM send failed after retries — dead letter');
    await this._writeDeadLetter(meta, lastError);
    return false;
  }

  /**
   * @private
   */
  async _writeDeadLetter(meta, error) {
    try {
      if (this._activityRepo) {
        await this._activityRepo.createActivityLog({
          action: 'FCM_DEAD_LETTER',
          data: {
            ...meta,
            error: error?.message || 'Unknown error',
          },
        });
      }
    } catch (err) {
      log.warn({ err: err.message }, 'Failed to write FCM dead letter');
    }
  }

  /**
   * Normalize payload values to strings (FCM data messages require string values).
   * @private
   */
  _normalizePayload(payload) {
    const result = {};
    for (const [key, value] of Object.entries(payload)) {
      result[key] = String(value);
    }
    result.timestamp = String(Date.now());
    return result;
  }

  /**
   * @private
   */
  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// -------------------------------------------------------------------
// Notification template functions (data-only FCM messages)
// -------------------------------------------------------------------

/**
 * @param {Object} opts
 * @param {string} opts.packerName
 * @param {string} opts.itemId
 * @param {string} opts.stationId
 * @returns {Object} data payload
 */
function notifyItemScanned({ packerName, itemId, stationId }) {
  return {
    type: 'ITEM_SCANNED',
    title: 'Item Scanned',
    body: `Item ${itemId} scanned by ${packerName} at ${stationId}`,
    packerName,
    itemId,
    stationId,
  };
}

/**
 * @param {Object} opts
 * @param {string} opts.packerName
 * @param {string} opts.boxId
 * @param {number} opts.itemCount
 * @param {string} opts.stationId
 * @returns {Object} data payload
 */
function notifyBoxClosed({ packerName, boxId, itemCount, stationId }) {
  return {
    type: 'BOX_CLOSED',
    title: 'Box Closed',
    body: `Box ${boxId} closed with ${itemCount} items by ${packerName} at ${stationId}`,
    packerName,
    boxId,
    itemCount,
    stationId,
  };
}

/**
 * @param {Object} opts
 * @param {string} opts.stationId
 * @param {string} opts.username
 * @param {string} opts.fromStatus
 * @param {string} opts.toStatus
 * @returns {Object} data payload
 */
function notifyStatusChange({ stationId, username, fromStatus, toStatus }) {
  return {
    type: 'STATUS_CHANGE',
    title: 'Status Update',
    body: `${stationId} (${username}) changed from ${fromStatus} to ${toStatus}`,
    stationId,
    username,
    fromStatus,
    toStatus,
  };
}

/**
 * @param {Object} opts
 * @param {string} opts.stationId
 * @param {string} opts.username
 * @param {string} opts.eventType
 * @returns {Object} data payload
 */
function notifySessionEvent({ stationId, username, eventType }) {
  return {
    type: 'SESSION_EVENT',
    title: 'Session Event',
    body: `${username} ${eventType} at ${stationId}`,
    stationId,
    username,
    eventType,
  };
}

/**
 * @param {Object} opts
 * @param {string} opts.stationId
 * @param {string} opts.username
 * @param {string} opts.errorMessage
 * @returns {Object} data payload
 */
function notifyErrorReport({ stationId, username, errorMessage }) {
  return {
    type: 'ERROR_REPORT',
    title: 'Error Report',
    body: `Error from ${username} at ${stationId}: ${errorMessage}`,
    stationId,
    username,
    errorMessage,
  };
}

module.exports = {
  NotificationService,
  notifyItemScanned,
  notifyBoxClosed,
  notifyStatusChange,
  notifySessionEvent,
  notifyErrorReport,
};
