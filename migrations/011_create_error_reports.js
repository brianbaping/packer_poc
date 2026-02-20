/**
 * Migration 011: Create packer.error_reports table
 * Persists frontend error reports with context for debugging.
 * Replaces POC console-only logging.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'error_reports' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      station_id: {
        type: 'varchar(100)',
      },
      username: {
        type: 'varchar(100)',
      },
      error_message: {
        type: 'text',
      },
      stack_trace: {
        type: 'text',
      },
      component: {
        type: 'varchar(200)',
      },
      context: {
        type: 'jsonb',
      },
      reported_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
      notification_sent: {
        type: 'boolean',
        default: false,
      },
    }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'error_reports' });
};
