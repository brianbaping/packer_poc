/**
 * Migration 006: Create packer.api_logs partitioned table
 * Partitioned by RANGE on logged_at (monthly partitions).
 * BRIN index on logged_at for efficient range scans.
 * Creates initial 3 monthly partitions based on current date.
 */

exports.up = (pgm) => {
  // Create the partitioned parent table using raw SQL
  // node-pg-migrate does not natively support PARTITION BY
  pgm.sql(`
    CREATE TABLE packer.api_logs (
      id UUID DEFAULT gen_random_uuid(),
      station_id VARCHAR(100),
      username VARCHAR(100),
      endpoint VARCHAR(500),
      method VARCHAR(10),
      status_code INTEGER,
      duration_ms NUMERIC(10,2),
      request_payload JSONB,
      response_payload JSONB,
      error TEXT,
      logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (id, logged_at)
    ) PARTITION BY RANGE (logged_at)
  `);

  // Create BRIN index on logged_at
  pgm.sql(`
    CREATE INDEX idx_api_logs_logged_at_brin
    ON packer.api_logs USING BRIN (logged_at)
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
      CREATE TABLE packer.api_logs_${suffix}
      PARTITION OF packer.api_logs
      FOR VALUES FROM ('${startStr}') TO ('${endStr}')
    `);
  }
};

exports.down = (pgm) => {
  pgm.sql('DROP TABLE IF EXISTS packer.api_logs CASCADE');
};
