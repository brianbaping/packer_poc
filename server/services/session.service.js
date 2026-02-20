'use strict';

/**
 * Session Service
 *
 * Manages work session lifecycle: start, close, snapshot saving,
 * and unclosed-session cleanup on server restart.
 */

const { createChildLogger } = require('../observability/logger');

const log = createChildLogger({ module: 'session' });

class SessionService {
  /**
   * @param {Object} sessionRepo - SessionRepository
   * @param {Object} activityRepo - ActivityRepository
   * @param {Object} snapshotRepo - SnapshotRepository
   * @param {Object} timeTrackingService - TimeTrackingService
   */
  constructor(sessionRepo, activityRepo, snapshotRepo, timeTrackingService) {
    this._sessionRepo = sessionRepo;
    this._activityRepo = activityRepo;
    this._snapshotRepo = snapshotRepo;
    this._timeTracking = timeTrackingService;
  }

  /**
   * Start a new work session.
   * @param {Object} opts
   * @param {string} opts.packerName
   * @param {string} opts.packerUsername
   * @param {string} opts.stationId
   * @returns {Promise<Object>} The created session
   */
  async startSession({ packerName, packerUsername, stationId }) {
    const loginTime = new Date().toISOString();

    const session = await this._sessionRepo.create({
      packerName,
      packerUsername,
      stationId,
      loginTime,
    });

    // Log initial "active" status
    await this._activityRepo.createStatusLog({
      sessionId: session.id,
      status: 'active',
      loggedAt: loginTime,
    });

    log.info({ sessionId: session.id, stationId, packerUsername }, 'Session started');
    return session;
  }

  /**
   * Close a work session with final metrics.
   * @param {string} sessionId
   * @param {Object} [metrics]
   * @param {number} [metrics.itemsPacked=0]
   * @param {number} [metrics.boxesPacked=0]
   * @returns {Promise<boolean>}
   */
  async closeSession(sessionId, { itemsPacked = 0, boxesPacked = 0 } = {}) {
    try {
      const session = await this._sessionRepo.findById(sessionId);
      if (!session) {
        log.warn({ sessionId }, 'Session not found for close');
        return false;
      }

      const logoutTime = new Date();
      const statusLogs = await this._activityRepo.getStatusLogsBySession(sessionId);

      const timeBreakdown = this._timeTracking.calculateTimeBreakdown(statusLogs, logoutTime);

      await this._sessionRepo.close(sessionId, {
        logoutTime: logoutTime.toISOString(),
        itemsPacked,
        boxesPacked,
        activeMinutes: timeBreakdown.activeMinutes,
        maintenanceMinutes: timeBreakdown.maintenanceMinutes,
        outOfWorkMinutes: timeBreakdown.outOfWorkMinutes,
      });

      // Save final snapshot
      const loginTime = new Date(session.login_time);
      const durationMinutes = (logoutTime - loginTime) / 60000;
      const itemsPerMinute = durationMinutes > 0 ? itemsPacked / durationMinutes : 0;

      await this._snapshotRepo.create({
        sessionId,
        capturedAt: logoutTime.toISOString(),
        itemsPacked,
        boxesPacked,
        itemsPerMinute: Math.round(itemsPerMinute * 10000) / 10000,
        status: 'closed',
      });

      log.info({ sessionId, itemsPacked, boxesPacked, ...timeBreakdown }, 'Session closed');
      return true;
    } catch (err) {
      log.error({ err: err.message, sessionId }, 'Error closing session');
      return false;
    }
  }

  /**
   * Save an activity snapshot.
   * @param {string} sessionId
   * @param {Object} snapshot
   * @param {number} snapshot.itemsPacked
   * @param {number} snapshot.boxesPacked
   * @param {number} snapshot.itemsPerMinute
   * @param {string} snapshot.status
   * @returns {Promise<Object>}
   */
  async saveSnapshot(sessionId, { itemsPacked, boxesPacked, itemsPerMinute, status }) {
    return this._snapshotRepo.create({
      sessionId,
      capturedAt: new Date().toISOString(),
      itemsPacked,
      boxesPacked,
      itemsPerMinute,
      status,
    });
  }

  /**
   * Close all unclosed sessions (called on startup).
   * @returns {Promise<number>} Number of sessions closed
   */
  async closeUnclosedSessions() {
    try {
      const unclosed = await this._sessionRepo.findUnclosed();
      if (unclosed.length === 0) {
        log.info('No unclosed sessions to clean up');
        return 0;
      }

      log.info({ count: unclosed.length }, 'Closing unclosed sessions from previous run');

      let closed = 0;
      for (const session of unclosed) {
        const ok = await this.closeSession(session.id, {
          itemsPacked: session.items_packed || 0,
          boxesPacked: session.boxes_packed || 0,
        });
        if (ok) {
          closed++;
        }
      }

      log.info({ closed, total: unclosed.length }, 'Unclosed session cleanup complete');
      return closed;
    } catch (err) {
      log.error({ err: err.message }, 'Error during unclosed session cleanup');
      return 0;
    }
  }
}

module.exports = SessionService;
