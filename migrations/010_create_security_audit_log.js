/**
 * Migration 010: Create packer.security_audit_log table
 * Records security events: logins, auth failures, rate limit hits, user management.
 * Nullable FK to users (events may not always have an associated user).
 */

exports.up = (pgm) => {
  pgm.createTable(
    { schema: 'packer', name: 'security_audit_log' },
    {
      id: {
        type: 'uuid',
        primaryKey: true,
        default: pgm.func('gen_random_uuid()'),
      },
      event_type: {
        type: 'varchar(100)',
        notNull: true,
      },
      user_id: {
        type: 'uuid',
        references: { schema: 'packer', name: 'users' },
        onDelete: 'SET NULL',
      },
      username: {
        type: 'varchar(100)',
      },
      ip_address: {
        type: 'inet',
      },
      details: {
        type: 'jsonb',
      },
      occurred_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('NOW()'),
      },
    }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'security_audit_log' },
    [{ name: 'event_type' }, { name: 'occurred_at', sort: 'DESC' }],
    { name: 'idx_security_audit_event_occurred' }
  );

  pgm.createIndex(
    { schema: 'packer', name: 'security_audit_log' },
    [{ name: 'user_id' }, { name: 'occurred_at', sort: 'DESC' }],
    { name: 'idx_security_audit_user_occurred' }
  );
};

exports.down = (pgm) => {
  pgm.dropTable({ schema: 'packer', name: 'security_audit_log' });
};
