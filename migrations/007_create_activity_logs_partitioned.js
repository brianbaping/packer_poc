/**
 * Migration 007: Create packer.activity_logs partitioned table
 * Partitioned by RANGE on logged_at (monthly partitions).
 * BRIN index on logged_at for efficient range scans.
 * Creates initial 3 monthly partitions based on current date.
 */

exports.up = (pgm) => {
  // Create the partitioned parent table
  pgm.sql(`
    CREATE TABLE packer.activity_logs (
      id UUID DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES packer.users(id),
      action VARCHAR(100) NOT NULL,
      data JSONB,
      session_id UUID,
      logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (id, logged_at)
    ) PARTITION BY RANGE (logged_at)
  `);

  // Create BRIN index on logged_at
  pgm.sql(`
    CREATE INDEX idx_activity_logs_logged_at_brin
    ON packer.activity_logs USING BRIN (logged_at)
  `);

  // Create initial 3 monthly partitions starting from current month
  const now = new Date();
  for (let i = 0; i < 3; i++) {
    const start = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + i + 1, 1);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);
    const suffix = `${start.getFullYear()}_${String(start.getMonth() + 1).padStart(2, '0')}`;

    pgm.sql(`
      CREATE TABLE packer.activity_logs_${suffix}
      PARTITION OF packer.activity_logs
      FOR VALUES FROM ('${startStr}') TO ('${endStr}')
    `);
  }
};

exports.down = (pgm) => {
  pgm.sql('DROP TABLE IF EXISTS packer.activity_logs CASCADE');
};
