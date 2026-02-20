/**
 * Migration 002: Create packer.users table
 * UUID PK, bcrypt password hash, VARCHAR(50)[] roles array, soft-delete via is_active.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'users' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      username: {
        type: 'varchar(100)',
        notNull: true,
        unique: true,
      },
      password_hash: {
        type: 'varchar(255)',
        notNull: true,
      },
      display_name: {
        type: 'varchar(200)',
      },
      workstation_id: {
        type: 'varchar(100)',
      },
      roles: {
        type: 'varchar(50)[]',
        notNull: true,
        default: pgm.func("ARRAY[]::varchar(50)[]"),
      },
      is_active: {
        type: 'boolean',
        default: true,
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

  pgm.createIndex({ schema: 'packer', name: 'users' }, 'roles', {
    method: 'gin',
    name: 'idx_users_roles_gin',
  });
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'users' });
};
