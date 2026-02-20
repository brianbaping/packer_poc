/**
 * Migration 009: Create packer.refresh_tokens table
 * Stores hashed JWT refresh tokens tied to users and workstations.
 * FK ON DELETE CASCADE to users.
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'refresh_tokens' },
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
      token_hash: {
        type: 'varchar(255)',
        notNull: true,
        unique: true,
      },
      workstation_id: {
        type: 'varchar(100)',
      },
      expires_at: {
        type: 'timestamptz',
        notNull: true,
      },
      created_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
    }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'refresh_tokens' },
    ['user_id', 'expires_at'],
    { name: 'idx_refresh_tokens_user_expires' }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'refresh_tokens' });
};
