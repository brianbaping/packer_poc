/**
 * Shared formatters consumed by both packer-app and supervisor-app.
 */

/**
 * Format a date/time string for display.
 * @param {string|Date} dateInput - ISO date string or Date object
 * @returns {string} Formatted date string e.g. "02/20/2026, 03:45:12 PM"
 */
export function formatDateTime(dateInput) {
  if (!dateInput) {
    return '';
  }
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

/**
 * Format a duration in minutes to a human-readable string.
 * @param {number} minutes - Duration in minutes
 * @returns {string} e.g. "2h 15m" or "45m"
 */
export function formatDuration(minutes) {
  if (minutes === null || minutes === undefined || isNaN(minutes) || minutes < 0) {
    return '0m';
  }
  const totalMinutes = Math.floor(minutes);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m`;
  }
  return `${mins}m`;
}

/**
 * Format an items-per-minute rate for display.
 * @param {number} rate - Items per minute
 * @returns {string} e.g. "1.25"
 */
export function formatItemsPerMinute(rate) {
  if (rate === null || rate === undefined || isNaN(rate)) {
    return '0.00';
  }
  return Number(rate).toFixed(2);
}

/**
 * Format a station status for display.
 * @param {string} status - Raw status string
 * @returns {string} Human-readable status
 */
export function formatStatus(status) {
  if (!status) {
    return 'Unknown';
  }
  const statusMap = {
    active: 'Active',
    maintenance: 'Maintenance',
    'out-of-work': 'Out of Work',
    out_of_work: 'Out of Work',
    offline: 'Offline',
    idle: 'Idle',
  };
  return statusMap[status.toLowerCase()] || status.charAt(0).toUpperCase() + status.slice(1);
}
