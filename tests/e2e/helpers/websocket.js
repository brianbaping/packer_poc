/**
 * E2E WebSocket Helpers
 *
 * Utilities for interacting with Socket.IO WebSocket connections
 * in Playwright E2E tests.
 */

/**
 * Waits for the WebSocket connection indicator to show "connected" state.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} [timeout=10000]
 */
export async function waitForWebSocketConnection(page, timeout = 10000) {
  // The app likely has a visual connection indicator
  // Try multiple selectors that could indicate connection status
  try {
    await page.waitForSelector(
      '[data-testid="ws-connected"], [data-connected="true"], .connected, .ws-status-connected',
      { timeout, state: 'visible' }
    );
  } catch {
    // If no explicit indicator, wait for the station grid or dashboard to load
    // which implies the WebSocket is connected
    await page.waitForSelector(
      '[data-testid="dashboard"], [data-testid="station-grid"], .dashboard, .packer-dashboard',
      { timeout }
    );
  }
}

/**
 * Emits a Socket.IO event from within the browser context.
 * Assumes the app exposes the socket instance on window or through context.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} event - Socket.IO event name
 * @param {object} data - Event payload
 */
export async function emitSocketEvent(page, event, data) {
  await page.evaluate(
    ({ eventName, eventData }) => {
      // The app's WebSocket provider likely stores the socket
      // on window.__socket or similar for testing
      const socket =
        window.__socket ||
        window.__io ||
        document.querySelector('[data-socket]')?.__socket;
      if (socket && socket.connected) {
        socket.emit(eventName, eventData);
      } else {
        throw new Error('Socket.IO client not found or not connected');
      }
    },
    { eventName: event, eventData: data }
  );
}

/**
 * Listens for a Socket.IO event within the browser context.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} event - Socket.IO event name
 * @param {number} [timeout=5000]
 * @returns {Promise<any>} The event data
 */
export async function waitForSocketEvent(page, event, timeout = 5000) {
  return page.evaluate(
    ({ eventName, timeoutMs }) => {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Timeout waiting for socket event: ${eventName}`)),
          timeoutMs
        );
        const socket =
          window.__socket ||
          window.__io ||
          document.querySelector('[data-socket]')?.__socket;
        if (!socket) {
          clearTimeout(timer);
          reject(new Error('Socket.IO client not found'));
          return;
        }
        socket.once(eventName, (data) => {
          clearTimeout(timer);
          resolve(data);
        });
      });
    },
    { eventName: event, timeoutMs: timeout }
  );
}
