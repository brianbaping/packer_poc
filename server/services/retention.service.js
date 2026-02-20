'use strict';

const cron = require('node-cron');
const { TABLE_NAMES } = require('../database/schema-registry');

/**
 * RetentionService — scheduled data retention and cleanup.
 *
 * Runs daily at 2am UTC:
 * - Drop old api_logs and activity_logs partitions (90 days)
 * - Clean old snapshots (90 days)
 * - Clean old status logs (1 year, 1000-row batches)
 * - Clean old work sessions (1 year)
 * - Clean old security audit logs (90 days)
 */
class RetentionService {
  /**
   * @param {import('../repositories/activity.repository').ActivityRepository} activityRepository
   * @param {import('../repositories/snapshot.repository').SnapshotRepository} snapshotRepository
   * @param {import('../database/db').DatabaseService} db
   * @param {object} [logger] - pino-compatible logger
   */
  constructor(activityRepository, snapshotRepository, db, logger) {
    this._activityRepo = activityRepository;
    this._snapshotRepo = snapshotRepository;
    this._db = db;
    this._logger = logger || console;
    this._cronJob = null;
  }

  /**
   * Register the retention cron job (daily at 2am UTC).
   */
  schedule() {
    this._cronJob = cron.schedule(
      '0 2 * * *',
      async () => {
        this._logger.info('Starting scheduled data retention...');
        try {
          await this.runRetention();
          this._logger.info('Scheduled data retention completed');
        } catch (err) {
          this._logger.error({ err }, 'Scheduled data retention failed');
        }
      },
      {
        timezone: 'UTC',
      }
    );

    this._logger.info('Data retention scheduled at 2am UTC daily');
  }

  /**
   * Stop the cron job.
   */
  stop() {
    if (this._cronJob) {
      this._cronJob.stop();
      this._cronJob = null;
    }
  }

  /**
   * Run all retention tasks.
   */
  async runRetention() {
    await this.dropOldApiLogPartitions();
    await this.dropOldActivityLogPartitions();
    await this.cleanOldSnapshots();
    await this.cleanOldStatusLogs();
    await this.cleanOldWorkSessions();
    await this.cleanOldSecurityAuditLogs();
  }

  /**
   * Drop api_logs partitions older than 90 days.
   */
  async dropOldApiLogPartitions() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    try {
      const dropped = await this._activityRepo.deleteOldPartitions(TABLE_NAMES.API_LOGS, cutoff);
      this._logger.info(
        { count: dropped.length, partitions: dropped },
        'Dropped old api_logs partitions'
      );
    } catch (err) {
      this._logger.error({ err }, 'Failed to drop old api_logs partitions');
    }
  }

  /**
   * Drop activity_logs partitions older than 90 days.
   */
  async dropOldActivityLogPartitions() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    try {
      const dropped = await this._activityRepo.deleteOldPartitions(
        TABLE_NAMES.ACTIVITY_LOGS,
        cutoff
      );
      this._logger.info(
        { count: dropped.length, partitions: dropped },
        'Dropped old activity_logs partitions'
      );
    } catch (err) {
      this._logger.error({ err }, 'Failed to drop old activity_logs partitions');
    }
  }

  /**
   * Delete activity snapshots older than 90 days.
   */
  async cleanOldSnapshots() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    try {
      const count = await this._snapshotRepo.deleteOlderThan(cutoff);
      this._logger.info({ count }, 'Cleaned old activity snapshots');
    } catch (err) {
      this._logger.error({ err }, 'Failed to clean old snapshots');
    }
  }

  /**
   * Delete status logs older than 1 year in batches of 1000.
   */
  async cleanOldStatusLogs() {
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 1);

    try {
      const count = await this._activityRepo.deleteOldStatusLogs(cutoff, 1000);
      this._logger.info({ count }, 'Cleaned old status logs');
    } catch (err) {
      this._logger.error({ err }, 'Failed to clean old status logs');
    }
  }

  /**
   * Delete work sessions older than 1 year.
   */
  async cleanOldWorkSessions() {
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 1);

    try {
      const result = await this._db.query(
        `DELETE FROM ${TABLE_NAMES.WORK_SESSIONS}
         WHERE login_time < $1 AND logout_time IS NOT NULL`,
        [cutoff.toISOString()]
      );

      const count = result.rowCount || 0;
      this._logger.info({ count }, 'Cleaned old work sessions');
    } catch (err) {
      this._logger.error({ err }, 'Failed to clean old work sessions');
    }
  }

  /**
   * Delete security audit logs older than 90 days.
   */
  async cleanOldSecurityAuditLogs() {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    try {
      const result = await this._db.query(
        `DELETE FROM ${TABLE_NAMES.SECURITY_AUDIT_LOG}
         WHERE occurred_at < $1`,
        [cutoff.toISOString()]
      );

      const count = result.rowCount || 0;
      this._logger.info({ count }, 'Cleaned old security audit logs');
    } catch (err) {
      this._logger.error({ err }, 'Failed to clean old security audit logs');
    }
  }
}

module.exports = { RetentionService };
