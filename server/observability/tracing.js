'use strict';

/**
 * OpenTelemetry Tracing
 *
 * Auto-instrumentation setup. Initializes only when
 * OTEL_EXPORTER_OTLP_ENDPOINT is set; otherwise, acts as a no-op.
 */

let sdk = null;

/**
 * Initialize OpenTelemetry tracing.
 * Safe to call even when the OTLP endpoint is not configured.
 * @returns {void}
 */
function initTracing() {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

  if (!endpoint) {
    // No-op when no exporter is configured
    return;
  }

  try {
    const { NodeSDK } = require('@opentelemetry/sdk-node');
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
    const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');

    const exporter = new OTLPTraceExporter({ url: `${endpoint}/v1/traces` });

    sdk = new NodeSDK({
      traceExporter: exporter,
      instrumentations: [
        getNodeAutoInstrumentations({
          '@opentelemetry/instrumentation-fs': { enabled: false },
        }),
      ],
      serviceName: 'is-packer',
    });

    sdk.start();
  } catch (err) {
    // Non-fatal — tracing is optional
    const { logger } = require('./logger');
    logger.warn({ err: err.message }, 'OpenTelemetry tracing initialization failed');
  }
}

/**
 * Gracefully shut down the SDK (for server shutdown).
 * @returns {Promise<void>}
 */
async function shutdownTracing() {
  if (sdk) {
    try {
      await sdk.shutdown();
    } catch (_) {
      // Ignore shutdown errors
    }
  }
}

module.exports = { initTracing, shutdownTracing };
