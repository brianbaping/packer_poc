/**
 * Packer-specific formatters. Re-exports shared formatters
 * and adds any packer-app specific formatting.
 */
export {
  formatDateTime,
  formatDuration,
  formatItemsPerMinute,
  formatStatus,
} from '@packing/shared';

/**
 * Format a picklist item's remaining count.
 * @param {Object} item
 * @returns {number}
 */
export function getRemainingQuantity(item) {
  return Math.max(0, (item.orderQuantity || 0) - (item.packedQuantity || 0));
}

/**
 * Get a unique key for a picklist item.
 * @param {Object} item
 * @returns {string}
 */
export function getItemKey(item) {
  if (item.serialNumber) {
    return `${item.line}|${item.serialNumber}`;
  }
  return item.line;
}
