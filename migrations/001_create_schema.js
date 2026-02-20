/**
 * Migration 001: Create the packer schema
 * All application tables live under the packer schema for namespace isolation.
 */

exports.up = (pgm) => {
  pgm.sql('CREATE SCHEMA IF NOT EXISTS packer');
};

exports.down = (pgm) => {
  pgm.sql('DROP SCHEMA IF EXISTS packer CASCADE');
};
