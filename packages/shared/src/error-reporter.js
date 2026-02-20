/**
 * Error Reporter — batches frontend errors and POSTs to /report-issue.
 *
 * Accumulates errors and sends them in batches (max 5 per 10-second window)
 * to avoid overwhelming the backend.
 */
import { ENDPOINTS } from './api/endpoints.js';

const BATCH_INTERVAL_MS = 10000;
const MAX_BATCH_SIZE = 5;

/** @type {Array<Object>} */
let errorQueue = [];

/** @type {ReturnType<typeof setTimeout>|null} */
let flushTimer = null;

/**
 * Report a frontend error. Queued for batch submission.
 * @param {Object} params
 * @param {string} params.errorMessage
 * @param {string} [params.stackTrace]
 * @param {string} [params.component]
 * @param {Object} [params.context]
 * @param {string} [params.stationId]
 * @param {string} [params.username]
 */
export function reportError({
  errorMessage,
  stackTrace,
  component,
  context,
  stationId,
  username,
}) {
  errorQueue.push({
    errorMessage,
    stackTrace: stackTrace || '',
    component: component || '',
    context: context || {},
    stationId: stationId || '',
    username: username || '',
    timestamp: new Date().toISOString(),
  });

  // If batch is full, flush immediately
  if (errorQueue.length >= MAX_BATCH_SIZE) {
    flushErrors();
    return;
  }

  // Otherwise schedule a flush
  if (!flushTimer) {
    flushTimer = setTimeout(flushErrors, BATCH_INTERVAL_MS);
  }
}

/**
 * Flush all queued errors to the backend.
 */
export function flushErrors() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (errorQueue.length === 0) return;

  // Take up to MAX_BATCH_SIZE errors
  const batch = errorQueue.splice(0, MAX_BATCH_SIZE);

  // Send each error individually (the endpoint expects single reports)
  for (const error of batch) {
    fetch(ENDPOINTS.REPORT_ISSUE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(error),
    }).catch(() => {
      // Swallow — we do not re-queue to avoid infinite loops
    });
  }

  // If there are still errors in the queue, schedule another flush
  if (errorQueue.length > 0) {
    flushTimer = setTimeout(flushErrors, BATCH_INTERVAL_MS);
  }
}

/**
 * For testing — reset the queue and timer.
 */
export function _resetForTesting() {
  errorQueue = [];
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

/**
 * For testing — get current queue length.
 */
export function _getQueueLength() {
  return errorQueue.length;
}
