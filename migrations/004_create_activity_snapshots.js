/**
 * Migration 004: Create packer.activity_snapshots table
 * Point-in-time snapshots of packer activity during a session.
 * FK CASCADE from work_sessions.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'activity_snapshots' },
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
      captured_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
      items_packed: {
        type: 'integer',
        default: 0,
      },
      boxes_packed: {
        type: 'integer',
        default: 0,
      },
      items_per_minute: {
        type: 'numeric(10,4)',
        default: 0,
      },
      status: {
        type: 'varchar(50)',
      },
    }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'activity_snapshots' },
    'session_id',
    { name: 'idx_activity_snapshots_session' }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'activity_snapshots' });
};
