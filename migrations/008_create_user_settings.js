/**
 * Migration 008: Create packer.user_settings table
 * Stores per-user key-value settings with JSONB values.
 * UNIQUE constraint on (user_id, setting_key) for upsert support.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'user_settings' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      user_id: {
        type: 'uuid',
        notNull: true,
        references: { schema: 'packer', name: 'users' },
        onDelete: 'CASCADE',
      },
      setting_key: {
        type: 'varchar(100)',
        notNull: true,
      },
      setting_value: {
        type: 'jsonb',
        notNull: true,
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

  pgm.addConstraint({ schema: 'packer', name: 'user_settings' }, 'uq_user_settings_user_key', {
    unique: ['user_id', 'setting_key'],
  });
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'user_settings' });
};
