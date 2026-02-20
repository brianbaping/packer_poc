/**
 * Tests for shared validators
 */
import { describe, it, expect } from 'vitest';
import {
  validateBarcode,
  validateUsername,
  validateStation,
} from '../src/utils/validators.js';

describe('validateBarcode', () => {
  it('should accept valid barcodes', () => {
    expect(validateBarcode('ABC123')).toEqual({ valid: true });
    expect(validateBarcode('T12345')).toEqual({ valid: true });
    expect(validateBarcode('123|456')).toEqual({ valid: true });
    expect(validateBarcode('A-B-C')).toEqual({ valid: true });
  });

  it('should reject empty barcodes', () => {
    expect(validateBarcode('').valid).toBe(false);
    expect(validateBarcode(null).valid).toBe(false);
    expect(validateBarcode(undefined).valid).toBe(false);
    expect(validateBarcode('   ').valid).toBe(false);
  });

  it('should reject barcodes with invalid characters', () => {
    const result = validateBarcode('ABC@123');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('only contain');
  });
});

describe('validateUsername', () => {
  it('should accept valid usernames', () => {
    expect(validateUsername('john.doe').valid).toBe(true);
    expect(validateUsername('jd').valid).toBe(true);
    expect(validateUsername('user_123').valid).toBe(true);
  });

  it('should reject empty usernames', () => {
    expect(validateUsername('').valid).toBe(false);
    expect(validateUsername(null).valid).toBe(false);
  });

  it('should reject too-short usernames', () => {
    const result = validateUsername('a');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('at least 2');
  });

  it('should reject too-long usernames', () => {
    const result = validateUsername('a'.repeat(101));
    expect(result.valid).toBe(false);
    expect(result.error).toContain('at most 100');
  });

  it('should reject usernames with invalid characters', () => {
    const result = validateUsername('user@name');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('only contain');
  });
});

describe('validateStation', () => {
  it('should accept valid station IDs', () => {
    expect(validateStation('WS-001').valid).toBe(true);
    expect(validateStation('Station1').valid).toBe(true);
  });

  it('should reject empty station IDs', () => {
    expect(validateStation('').valid).toBe(false);
    expect(validateStation(null).valid).toBe(false);
    expect(validateStation('   ').valid).toBe(false);
  });

  it('should reject too-long station IDs', () => {
    const result = validateStation('a'.repeat(101));
    expect(result.valid).toBe(false);
    expect(result.error).toContain('at most 100');
  });
});
