'use strict';

/**
 * Socket.IO Event Handlers
 *
 * Handles all real-time WebSocket events with Zod validation.
 */

const { z } = require('zod');
const { createChildLogger } = require('../observability/logger');
const {
  websocketConnectionsTotal,
  websocketEventsTotal,
  stationCountActive,
} = require('../observability/metrics');

const log = createChildLogger({ module: 'socket-handlers' });

// Zod schemas for event payloads
const registerStationSchema = z.object({
  stationId: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
});

const stationStatusSchema = z.object({
  stationId: z.string().min(1),
  status: z.string().min(1),
  itemsPacked: z.number().default(0),
  boxesPacked: z.number().default(0),
  itemsPerMinute: z.number().default(0),
});

const requestHelpSchema = z.object({
  stationId: z.string().min(1),
  message: z.string().optional(),
});

const clearHelpSchema = z.object({
  stationId: z.string().min(1),
});

const maintenanceSchema = z.object({
  stationId: z.string().min(1),
  active: z.boolean(),
});

const outOfWorkSchema = z.object({
  stationId: z.string().min(1),
  active: z.boolean(),
});

const supervisorMessageSchema = z.object({
  targetUsername: z.string().min(1),
  message: z.string().min(1),
});

const acknowledgeMessageSchema = z.object({
  stationId: z.string().min(1),
});

/**
 * Register all Socket.IO event handlers.
 *
 * @param {Object} io - Socket.IO server instance
 * @param {Object} deps
 * @param {Object} deps.sessionService
 * @param {Object} deps.activityRepo
 * @param {Object} deps.stationStateService
 * @param {Function} deps.createEventAuthMiddleware
 */
function registerSocketHandlers(
  io,
  { sessionService, activityRepo, stationStateService, createEventAuthMiddleware }
) {
  const supervisorAuth = createEventAuthMiddleware('supervisor', 'admin');

  io.on('connection', (socket) => {
    log.info({ socketId: socket.id, username: socket.user?.username }, 'Socket connected');
    websocketConnectionsTotal.inc();

    // Track which station this socket is associated with
    let registeredStationId = null;

    // --- register-station ---
    socket.on('register-station', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'register-station' });
      const parsed = registerStationSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error', parsed.error.issues);
      }

      const { stationId, username, displayName } = parsed.data;

      // Check for duplicate packer
      const existing = await stationStateService.findByUsername(username);
      if (existing && existing.stationId !== stationId) {
        return emitError(
          socket,
          callback,
          `User ${username} is already registered at station ${existing.stationId}`
        );
      }

      try {
        // Start session
        const session = await sessionService.startSession({
          packerName: displayName,
          packerUsername: username,
          stationId,
        });

        // Store session ID on socket for disconnect cleanup
        socket.sessionId = session.id;
        registeredStationId = stationId;

        // Set station state
        await stationStateService.set(stationId, {
          stationId,
          username,
          displayName,
          status: 'active',
          itemsPacked: 0,
          boxesPacked: 0,
          itemsPerMinute: 0,
          needsHelp: false,
          helpMessage: '',
          hasMessage: false,
          message: '',
        });

        // Join station room
        socket.join(`station:${stationId}`);
        socket.join('supervisors'); // Also receive supervisor broadcasts

        stationCountActive.inc();

        // Broadcast updated stations
        await broadcastAllStations(io, stationStateService);

        if (typeof callback === 'function') {
          callback({ success: true, sessionId: session.id });
        }

        socket.emit('station-registered', { stationId, sessionId: session.id });
        log.info({ stationId, username }, 'Station registered');
      } catch (err) {
        log.error({ err: err.message }, 'register-station failed');
        emitError(socket, callback, err.message);
      }
    });

    // --- station-status ---
    socket.on('station-status', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'station-status' });
      const parsed = stationStatusSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error', parsed.error.issues);
      }

      try {
        const { stationId, status, itemsPacked, boxesPacked, itemsPerMinute } = parsed.data;
        const currentState = await stationStateService.get(stationId);
        if (!currentState) {
          return;
        }

        await stationStateService.set(stationId, {
          ...currentState,
          status,
          itemsPacked,
          boxesPacked,
          itemsPerMinute,
        });

        // Log status and activity
        if (socket.sessionId) {
          activityRepo
            .createStatusLog({
              sessionId: socket.sessionId,
              status,
              loggedAt: new Date().toISOString(),
            })
            .catch((err) => log.warn({ err: err.message }, 'Failed to create status log'));

          activityRepo
            .createActivityLog({
              action: 'station_status_update',
              data: parsed.data,
              sessionId: socket.sessionId,
            })
            .catch((err) => log.warn({ err: err.message }, 'Failed to create activity log'));
        }

        await broadcastAllStations(io, stationStateService);

        if (typeof callback === 'function') {
          callback({ success: true });
        }
      } catch (err) {
        log.error({ err: err.message }, 'station-status failed');
        emitError(socket, callback, err.message);
      }
    });

    // --- request-help ---
    socket.on('request-help', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'request-help' });
      const parsed = requestHelpSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { stationId, message } = parsed.data;
      const currentState = await stationStateService.get(stationId);
      if (currentState) {
        await stationStateService.set(stationId, {
          ...currentState,
          needsHelp: true,
          helpMessage: message || '',
        });
        await broadcastAllStations(io, stationStateService);
      }
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- clear-help ---
    socket.on('clear-help', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'clear-help' });
      const parsed = clearHelpSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { stationId } = parsed.data;
      const currentState = await stationStateService.get(stationId);
      if (currentState) {
        await stationStateService.set(stationId, {
          ...currentState,
          needsHelp: false,
          helpMessage: '',
        });
        await broadcastAllStations(io, stationStateService);
      }
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- maintenance ---
    socket.on('maintenance', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'maintenance' });
      const parsed = maintenanceSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { stationId, active } = parsed.data;
      const status = active ? 'maintenance' : 'active';

      const currentState = await stationStateService.get(stationId);
      if (currentState) {
        await stationStateService.set(stationId, { ...currentState, status });

        if (socket.sessionId) {
          activityRepo
            .createStatusLog({
              sessionId: socket.sessionId,
              status,
              loggedAt: new Date().toISOString(),
            })
            .catch((err) => log.warn({ err: err.message }, 'Status log failed'));
        }

        await broadcastAllStations(io, stationStateService);
      }
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- out-of-work ---
    socket.on('out-of-work', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'out-of-work' });
      const parsed = outOfWorkSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { stationId, active } = parsed.data;
      const status = active ? 'out-of-work' : 'active';

      const currentState = await stationStateService.get(stationId);
      if (currentState) {
        await stationStateService.set(stationId, { ...currentState, status });

        if (socket.sessionId) {
          activityRepo
            .createStatusLog({
              sessionId: socket.sessionId,
              status,
              loggedAt: new Date().toISOString(),
            })
            .catch((err) => log.warn({ err: err.message }, 'Status log failed'));
        }

        await broadcastAllStations(io, stationStateService);
      }
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- supervisor-message ---
    socket.on('supervisor-message', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'supervisor-message' });

      if (!supervisorAuth(socket, data, callback)) {
        return;
      }

      const parsed = supervisorMessageSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { targetUsername, message } = parsed.data;
      const targetStation = await stationStateService.findByUsername(targetUsername);

      if (!targetStation) {
        return emitError(socket, callback, `User ${targetUsername} not found`);
      }

      // Set hasMessage in state
      await stationStateService.set(targetStation.stationId, {
        ...targetStation,
        hasMessage: true,
        message,
      });

      // Emit to target station room
      io.to(`station:${targetStation.stationId}`).emit('message', {
        from: socket.user?.username || 'Supervisor',
        message,
        timestamp: new Date().toISOString(),
      });

      await broadcastAllStations(io, stationStateService);
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- acknowledge-message ---
    socket.on('acknowledge-message', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'acknowledge-message' });
      const parsed = acknowledgeMessageSchema.safeParse(data);
      if (!parsed.success) {
        return emitError(socket, callback, 'Validation error');
      }

      const { stationId } = parsed.data;
      const currentState = await stationStateService.get(stationId);
      if (currentState) {
        await stationStateService.set(stationId, {
          ...currentState,
          hasMessage: false,
          message: '',
        });
        await broadcastAllStations(io, stationStateService);
      }
      if (typeof callback === 'function') {
        callback({ success: true });
      }
    });

    // --- get-all-stations ---
    socket.on('get-all-stations', async (data, callback) => {
      websocketEventsTotal.inc({ event: 'get-all-stations' });

      if (!supervisorAuth(socket, data, callback)) {
        return;
      }

      try {
        const stations = await stationStateService.getAll();
        if (typeof callback === 'function') {
          callback({ success: true, stations });
        }
        socket.emit('all-stations', stations);
      } catch (err) {
        emitError(socket, callback, err.message);
      }
    });

    // --- disconnect ---
    socket.on('disconnect', async () => {
      websocketConnectionsTotal.dec();
      websocketEventsTotal.inc({ event: 'disconnect' });

      log.info({ socketId: socket.id, stationId: registeredStationId }, 'Socket disconnected');

      if (registeredStationId) {
        try {
          // Get current state for items/boxes counts
          const state = await stationStateService.get(registeredStationId);

          if (socket.sessionId) {
            await sessionService.closeSession(socket.sessionId, {
              itemsPacked: state?.itemsPacked || 0,
              boxesPacked: state?.boxesPacked || 0,
            });
          }

          await stationStateService.delete(registeredStationId);
          stationCountActive.dec();

          await broadcastAllStations(io, stationStateService);
        } catch (err) {
          log.error({ err: err.message }, 'Error during disconnect cleanup');
        }
      }
    });
  });
}

// -------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------

async function broadcastAllStations(io, stationStateService) {
  try {
    const stations = await stationStateService.getAll();
    io.emit('all-stations', stations);
  } catch (err) {
    log.warn({ err: err.message }, 'Failed to broadcast stations');
  }
}

function emitError(socket, callback, message, details) {
  const errorPayload = { error: message };
  if (details) {
    errorPayload.details = details;
  }

  if (typeof callback === 'function') {
    callback(errorPayload);
  } else {
    socket.emit('error', errorPayload);
  }
}

module.exports = registerSocketHandlers;
