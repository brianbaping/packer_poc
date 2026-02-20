'use strict';

/**
 * Time Tracking Service
 *
 * Calculates session time breakdowns (active, maintenance, out-of-work)
 * from status log transitions. All time math uses Date objects for
 * timezone-safe TIMESTAMPTZ arithmetic.
 */

class TimeTrackingService {
  /**
   * Calculate time breakdown from an array of status logs.
   *
   * @param {Array<{status: string, loggedAt: Date|string}>} statusLogs
   *   Sorted by loggedAt ASC. Each entry represents a transition to that status.
   * @param {Date|string} [endTime] - Optional end time; defaults to now.
   * @returns {{activeMinutes: number, maintenanceMinutes: number, outOfWorkMinutes: number}}
   */
  calculateTimeBreakdown(statusLogs, endTime) {
    const result = {
      activeMinutes: 0,
      maintenanceMinutes: 0,
      outOfWorkMinutes: 0,
    };

    if (!statusLogs || statusLogs.length === 0) {
      return result;
    }

    const endMs = endTime ? this._toMs(endTime) : Date.now();

    for (let i = 0; i < statusLogs.length; i++) {
      const currentMs = this._toMs(statusLogs[i].loggedAt || statusLogs[i].logged_at);
      const nextMs =
        i < statusLogs.length - 1
          ? this._toMs(statusLogs[i + 1].loggedAt || statusLogs[i + 1].logged_at)
          : endMs;

      const minutes = Math.max(0, (nextMs - currentMs) / 60000);
      const status = statusLogs[i].status;

      if (status === 'active') {
        result.activeMinutes += minutes;
      } else if (status === 'maintenance') {
        result.maintenanceMinutes += minutes;
      } else if (status === 'out-of-work' || status === 'needs-work') {
        result.outOfWorkMinutes += minutes;
      }
      // Other statuses (idle, etc.) are ignored for breakdown
    }

    // Round to 2 decimal places for NUMERIC(10,2) compatibility
    result.activeMinutes = Math.round(result.activeMinutes * 100) / 100;
    result.maintenanceMinutes = Math.round(result.maintenanceMinutes * 100) / 100;
    result.outOfWorkMinutes = Math.round(result.outOfWorkMinutes * 100) / 100;

    return result;
  }

  /**
   * Convert various timestamp formats to milliseconds.
   * @param {Date|string|number} timestamp
   * @returns {number}
   * @private
   */
  _toMs(timestamp) {
    if (timestamp instanceof Date) {
      return timestamp.getTime();
    }
    if (typeof timestamp === 'string') {
      return new Date(timestamp).getTime();
    }
    return Number(timestamp);
  }
}

module.exports = TimeTrackingService;
