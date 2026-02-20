/**
 * Tests for barcode utility
 */
import { describe, it, expect } from 'vitest';
import { detectBarcodeType, buildApiUrl, getHttpMethodForIdType } from '../src/utils/barcode.js';

describe('detectBarcodeType', () => {
  it('should detect Tote IDs (starts with T)', () => {
    const result = detectBarcodeType('T12345');
    expect(result.idType).toBe('Tote');
    expect(result.type).toBe('Tote ID');
    expect(result.status).toBe('info');
  });

  it('should detect Picklist numbers (contains pipe)', () => {
    const result = detectBarcodeType('123|456');
    expect(result.idType).toBe('Picklist');
    expect(result.type).toBe('Picklist Number');
  });

  it('should detect Package IDs (numeric only)', () => {
    const result = detectBarcodeType('123456');
    expect(result.idType).toBe('Package');
    expect(result.type).toBe('Package ID');
  });

  it('should detect Serial Numbers (alphanumeric)', () => {
    const result = detectBarcodeType('ABC123DEF');
    expect(result.idType).toBe('Serial');
    expect(result.type).toBe('Serial Number');
  });

  it('should reject empty input', () => {
    expect(detectBarcodeType('').status).toBe('error');
    expect(detectBarcodeType(null).status).toBe('error');
    expect(detectBarcodeType('  ').status).toBe('error');
  });

  it('should reject invalid characters', () => {
    const result = detectBarcodeType('ABC@123');
    expect(result.status).toBe('error');
    expect(result.type).toBe('Invalid Format');
  });
});

describe('buildApiUrl', () => {
  it('should build tote URL', () => {
    const url = buildApiUrl('T123', 'Tote');
    expect(url).toContain('/totes/T123/close');
  });

  it('should build picklist URL', () => {
    const url = buildApiUrl('123|456', 'Picklist');
    expect(url).toContain('picklistNumber=');
  });

  it('should build package URL', () => {
    const url = buildApiUrl('123456', 'Package');
    expect(url).toContain('boxId=');
  });

  it('should build serial URL', () => {
    const url = buildApiUrl('SER123', 'Serial');
    expect(url).toContain('serialNumber=');
  });
});

describe('getHttpMethodForIdType', () => {
  it('should return POST for Tote', () => {
    expect(getHttpMethodForIdType('Tote')).toBe('POST');
  });

  it('should return GET for other types', () => {
    expect(getHttpMethodForIdType('Picklist')).toBe('GET');
    expect(getHttpMethodForIdType('Package')).toBe('GET');
    expect(getHttpMethodForIdType('Serial')).toBe('GET');
  });
});
