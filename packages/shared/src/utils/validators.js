/**
 * Shared validators for input validation.
 */

/**
 * Validate a scanned barcode value.
 * Must be non-empty, alphanumeric with optional pipe and dash characters.
 * @param {string} barcode
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateBarcode(barcode) {
  if (!barcode || barcode.trim() === '') {
    return { valid: false, error: 'Barcode cannot be empty' };
  }
  if (/[^a-zA-Z0-9|\-]/.test(barcode)) {
    return {
      valid: false,
      error: 'Barcode can only contain letters, numbers, pipes (|), and dashes (-)',
    };
  }
  return { valid: true };
}

/**
 * Validate a username.
 * Must be 2-100 characters, alphanumeric plus underscores and dots.
 * @param {string} username
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateUsername(username) {
  if (!username || username.trim() === '') {
    return { valid: false, error: 'Username is required' };
  }
  if (username.length < 2) {
    return { valid: false, error: 'Username must be at least 2 characters' };
  }
  if (username.length > 100) {
    return { valid: false, error: 'Username must be at most 100 characters' };
  }
  if (!/^[a-zA-Z0-9_.]+$/.test(username)) {
    return {
      valid: false,
      error: 'Username can only contain letters, numbers, underscores, and dots',
    };
  }
  return { valid: true };
}

/**
 * Validate a station/workstation identifier.
 * Must be non-empty and at most 100 characters.
 * @param {string} stationId
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateStation(stationId) {
  if (!stationId || stationId.trim() === '') {
    return { valid: false, error: 'Station ID is required' };
  }
  if (stationId.length > 100) {
    return { valid: false, error: 'Station ID must be at most 100 characters' };
  }
  return { valid: true };
}
