'use strict';

/**
 * Prometheus Metrics
 *
 * prom-client registry with default metrics enabled.
 * Exports metric instruments and a route handler for GET /metrics.
 */

const promClient = require('prom-client');

// Enable default metrics (GC, event loop, etc.)
const register = new promClient.Registry();
promClient.collectDefaultMetrics({ register });

// ----- HTTP metrics -----
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_ms',
  help: 'Duration of HTTP requests in milliseconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000],
  registers: [register],
});

// ----- WebSocket metrics -----
const websocketConnectionsTotal = new promClient.Gauge({
  name: 'websocket_connections_total',
  help: 'Number of active WebSocket connections',
  registers: [register],
});

const websocketEventsTotal = new promClient.Counter({
  name: 'websocket_events_total',
  help: 'Total number of WebSocket events processed',
  labelNames: ['event'],
  registers: [register],
});

// ----- Station metrics -----
const stationCountActive = new promClient.Gauge({
  name: 'station_count_active',
  help: 'Number of active packing stations',
  registers: [register],
});

// ----- Packing metrics -----
const boxesPackedTotal = new promClient.Counter({
  name: 'boxes_packed_total',
  help: 'Total number of boxes packed',
  registers: [register],
});

const itemsPackedTotal = new promClient.Counter({
  name: 'items_packed_total',
  help: 'Total number of items packed',
  registers: [register],
});

// ----- Database metrics -----
const dbQueryDuration = new promClient.Histogram({
  name: 'db_query_duration_ms',
  help: 'Duration of database queries in milliseconds',
  buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  registers: [register],
});

/**
 * Helper to record an HTTP request metric.
 * @param {string} method
 * @param {string} route
 * @param {number|string} status
 * @param {number} durationMs
 */
function recordHttpRequest(method, route, status, durationMs) {
  httpRequestDuration.labels(method, route, String(status)).observe(durationMs);
}

/**
 * Express route handler for GET /metrics.
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 */
async function metricsHandler(_req, res) {
  try {
    res.set('Content-Type', register.contentType);
    const metrics = await register.metrics();
    res.end(metrics);
  } catch (err) {
    res.status(500).end(err.message);
  }
}

module.exports = {
  register,
  httpRequestDuration,
  websocketConnectionsTotal,
  websocketEventsTotal,
  stationCountActive,
  boxesPackedTotal,
  itemsPackedTotal,
  dbQueryDuration,
  recordHttpRequest,
  metricsHandler,
};
