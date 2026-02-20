/**
 * Barcode Detection Utilities
 * Determines the type of scanned barcode/ID and builds API URLs.
 */

/**
 * Detects the type of scanned value based on format rules.
 * @param {string} scannedValue
 * @returns {{ type: string, idType: string, status: string }}
 */
export function detectBarcodeType(scannedValue) {
  if (!scannedValue || scannedValue.trim() === '') {
    return { type: 'Invalid Input', idType: '', status: 'error' };
  }

  if (/[^a-zA-Z0-9|\-]/.test(scannedValue)) {
    return { type: 'Invalid Format', idType: '', status: 'error' };
  }

  if (scannedValue.toUpperCase().startsWith('T')) {
    return { type: 'Tote ID', idType: 'Tote', status: 'info' };
  }

  if (scannedValue.includes('|')) {
    return { type: 'Picklist Number', idType: 'Picklist', status: 'info' };
  }

  if (/^\d+$/.test(scannedValue)) {
    return { type: 'Package ID', idType: 'Package', status: 'info' };
  }

  if (/^[a-zA-Z0-9]+$/.test(scannedValue)) {
    return { type: 'Serial Number', idType: 'Serial', status: 'info' };
  }

  return { type: 'Unknown Format', idType: 'Unknown', status: 'warning' };
}

/**
 * Builds API URL based on detected barcode type.
 * @param {string} scannedValue
 * @param {string} idType
 * @returns {string}
 */
export function buildApiUrl(scannedValue, idType) {
  const encoded = encodeURIComponent(scannedValue);
  const base = '/api/services/packing/v1';

  switch (idType) {
    case 'Tote':
      return `${base}/totes/${encoded}/close`;
    case 'Picklist':
      return `${base}/picklist-details?picklistNumber=${encoded}`;
    case 'Package':
      return `${base}/picklist-details?boxId=${encoded}`;
    case 'Serial':
      return `${base}/picklist-details?serialNumber=${encoded}`;
    default:
      return `${base}/picklist-details?picklistNumber=${encoded}`;
  }
}

/**
 * Determines HTTP method based on ID type.
 * @param {string} idType
 * @returns {string}
 */
export function getHttpMethodForIdType(idType) {
  return idType === 'Tote' ? 'POST' : 'GET';
}
