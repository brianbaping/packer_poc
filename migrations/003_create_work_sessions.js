/**
 * Migration 003: Create packer.work_sessions table
 * Tracks packer work sessions with time breakdown columns.
 * FK to packer.users ON DELETE RESTRICT.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'work_sessions' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      packer_name: {
        type: 'varchar(200)',
        notNull: true,
      },
      packer_username: {
        type: 'varchar(100)',
        notNull: true,
      },
      station_id: {
        type: 'varchar(100)',
        notNull: true,
      },
      login_time: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
      logout_time: {
        type: 'timestamptz',
      },
      items_packed: {
        type: 'integer',
        default: 0,
      },
      boxes_packed: {
        type: 'integer',
        default: 0,
      },
      active_minutes: {
        type: 'numeric(10,2)',
        default: 0,
      },
      maintenance_minutes: {
        type: 'numeric(10,2)',
        default: 0,
      },
      out_of_work_minutes: {
        type: 'numeric(10,2)',
        default: 0,
      },
      user_id: {
        type: 'uuid',
        references: { schema: 'packer', name: 'users' },
        onDelete: 'RESTRICT',
      },
      created_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
      updated_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
    }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'work_sessions' },
    ['packer_name', 'login_time'],
    { name: 'idx_work_sessions_packer_login' }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'work_sessions' });
};
