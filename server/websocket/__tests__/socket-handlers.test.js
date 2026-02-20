vi.mock('../../observability/logger', () => ({
  createChildLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('../../observability/metrics', () => ({
  websocketConnectionsTotal: { inc: vi.fn(), dec: vi.fn() },
  websocketEventsTotal: { inc: vi.fn() },
  stationCountActive: { inc: vi.fn(), dec: vi.fn() },
}));

describe('Socket Handlers', () => {
  let registerSocketHandlers;
  let mockIo, mockSocket, mockCallback;
  let mockSessionService, mockActivityRepo, mockStationStateService, mockCreateEventAuth;
  let connectionHandler;

  beforeEach(() => {
    vi.resetModules();
    vi.mock('../../observability/logger', () => ({
      createChildLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      }),
    }));
    vi.mock('../../observability/metrics', () => ({
      websocketConnectionsTotal: { inc: vi.fn(), dec: vi.fn() },
      websocketEventsTotal: { inc: vi.fn() },
      stationCountActive: { inc: vi.fn(), dec: vi.fn() },
    }));

    registerSocketHandlers = require('../socket-handlers');

    // Mock socket
    const eventHandlers = {};
    mockSocket = {
      id: 'socket-1',
      user: { id: 'user-1', username: 'testuser', roles: ['packer'], workstationId: 'WS-01' },
      on: vi.fn((event, handler) => {
        eventHandlers[event] = handler;
      }),
      emit: vi.fn(),
      join: vi.fn(),
      sessionId: null,
    };

    // Mock IO
    mockIo = {
      on: vi.fn((event, handler) => {
        if (event === 'connection') {
          connectionHandler = handler;
        }
      }),
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };

    mockCallback = vi.fn();

    mockSessionService = {
      startSession: vi.fn().mockResolvedValue({ id: 'session-1' }),
      closeSession: vi.fn().mockResolvedValue(true),
    };

    mockActivityRepo = {
      createStatusLog: vi.fn().mockResolvedValue(undefined),
      createActivityLog: vi.fn().mockResolvedValue(undefined),
    };

    mockStationStateService = {
      set: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue({
        stationId: 'ST-01',
        username: 'testuser',
        status: 'active',
        itemsPacked: 10,
        boxesPacked: 2,
      }),
      delete: vi.fn().mockResolvedValue(undefined),
      getAll: vi.fn().mockResolvedValue([]),
      findByUsername: vi.fn().mockResolvedValue(null),
    };

    mockCreateEventAuth = vi.fn((..._roles) => {
      return (_socket, _data, _callback) => true;
    });

    registerSocketHandlers(mockIo, {
      sessionService: mockSessionService,
      activityRepo: mockActivityRepo,
      stationStateService: mockStationStateService,
      createEventAuthMiddleware: mockCreateEventAuth,
    });

    // Trigger connection
    connectionHandler(mockSocket);
  });

  function getHandler(event) {
    const call = mockSocket.on.mock.calls.find((c) => c[0] === event);
    return call ? call[1] : null;
  }

  describe('register-station', () => {
    it('with duplicate username emits error and does not create session', async () => {
      mockStationStateService.findByUsername.mockResolvedValue({
        stationId: 'OTHER-STATION',
        username: 'testuser',
      });

      const handler = getHandler('register-station');
      await handler(
        { stationId: 'ST-01', username: 'testuser', displayName: 'Test' },
        mockCallback
      );

      expect(mockCallback).toHaveBeenCalledWith(
        expect.objectContaining({ error: expect.stringContaining('already registered') })
      );
      expect(mockSessionService.startSession).not.toHaveBeenCalled();
    });

    it('creates session and sets station state on valid data', async () => {
      const handler = getHandler('register-station');
      await handler(
        { stationId: 'ST-01', username: 'testuser', displayName: 'Test' },
        mockCallback
      );

      expect(mockSessionService.startSession).toHaveBeenCalledWith(
        expect.objectContaining({ stationId: 'ST-01', packerUsername: 'testuser' })
      );
      expect(mockStationStateService.set).toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
  });

  describe('station-status', () => {
    it('with invalid payload emits Zod validation error', async () => {
      const handler = getHandler('station-status');
      await handler({ status: 'active' }, mockCallback); // missing stationId

      expect(mockCallback).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Validation error' })
      );
    });

    it('updates station state with valid data', async () => {
      const handler = getHandler('station-status');
      mockSocket.sessionId = 'session-1';
      await handler(
        {
          stationId: 'ST-01',
          status: 'active',
          itemsPacked: 15,
          boxesPacked: 3,
          itemsPerMinute: 1.5,
        },
        mockCallback
      );

      expect(mockStationStateService.set).toHaveBeenCalled();
      expect(mockCallback).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
  });

  describe('supervisor-message', () => {
    it('from a packer-role socket emits authorization error when auth check fails', async () => {
      mockCreateEventAuth.mockReturnValue((_socket, _data, cb) => {
        if (typeof cb === 'function') {
          cb({ error: 'Requires one of roles: supervisor, admin' });
        }
        return false;
      });

      // Re-register handlers with new mock
      registerSocketHandlers(mockIo, {
        sessionService: mockSessionService,
        activityRepo: mockActivityRepo,
        stationStateService: mockStationStateService,
        createEventAuthMiddleware: mockCreateEventAuth,
      });

      const newSocket = {
        id: 'socket-packer',
        user: { id: '2', username: 'packer', roles: ['packer'] },
        on: vi.fn(),
        emit: vi.fn(),
        join: vi.fn(),
      };

      // Trigger connection on the new socket
      const newConnection = mockIo.on.mock.calls[mockIo.on.mock.calls.length - 1][1];
      newConnection(newSocket);

      const msgHandler = newSocket.on.mock.calls.find((c) => c[0] === 'supervisor-message');
      const cb = vi.fn();
      await msgHandler[1]({ targetUsername: 'alice', message: 'hello' }, cb);

      expect(cb).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
    });
  });

  describe('disconnect', () => {
    it('calls SessionService.closeSession and broadcasts updated state', async () => {
      // First register the station
      const registerHandler = getHandler('register-station');
      await registerHandler(
        { stationId: 'ST-01', username: 'testuser', displayName: 'Test' },
        vi.fn()
      );

      const disconnectHandler = getHandler('disconnect');
      await disconnectHandler();

      expect(mockSessionService.closeSession).toHaveBeenCalled();
      expect(mockStationStateService.delete).toHaveBeenCalled();
      expect(mockIo.emit).toHaveBeenCalledWith('all-stations', expect.any(Array));
    });
  });

  describe('get-all-stations', () => {
    it('returns all stations from StationStateService', async () => {
      mockStationStateService.getAll.mockResolvedValue([
        { stationId: 'ST-01', username: 'alice' },
        { stationId: 'ST-02', username: 'bob' },
      ]);

      const handler = getHandler('get-all-stations');
      await handler({}, mockCallback);

      expect(mockCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          stations: expect.arrayContaining([expect.objectContaining({ stationId: 'ST-01' })]),
        })
      );
    });
  });
});
