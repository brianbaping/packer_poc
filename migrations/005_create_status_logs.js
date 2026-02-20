/**
 * Migration 005: Create packer.status_logs table
 * Records status transitions within a work session for time tracking calculations.
 * FK CASCADE from work_sessions.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'status_logs' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      session_id: {
        type: 'uuid',
        notNull: true,
        references: { schema: 'packer', name: 'work_sessions' },
        onDelete: 'CASCADE',
      },
      status: {
        type: 'varchar(50)',
        notNull: true,
      },
      logged_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
    }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'status_logs' },
    ['session_id', { name: 'logged_at', sort: 'ASC' }],
    { name: 'idx_status_logs_session_logged_at' }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'status_logs' });
};
