# Frontend Architecture Design

## 1. Monorepo Structure and Package Organization

The production system retains the npm workspaces monorepo approach from the POC, with three frontend packages under `packages/`. The root `package.json` declares workspaces and centralizes shared dev dependencies (Vitest, Testing Library, Playwright).

```
packages/
  shared/                    # @packing/shared - shared library
    src/
      api/
        client.js            # HTTP client with logging, retry, interceptors
        auth.js              # Token management (Azure AD via backend proxy)
        endpoints.js         # NEW: Centralized API endpoint definitions
      websocket/
        client.js            # Socket.IO connection factory
        events.js            # NEW: WebSocket event constants and payload schemas
      errors/
        error-reporter.js    # NEW: Error reporting client (persists to backend DB)
        error-boundary.jsx   # NEW: React error boundary component
      utils/
        formatters.js        # Date, number, duration formatting
        validation.js        # Input validation functions
        barcode.js           # Barcode type detection and URL building
    hooks/
      index.js
      useAuth.js             # Auth state management
      useLocalStorage.js     # localStorage with JSON serialization
      useWebSocket.js        # Socket.IO hook with connection lifecycle
      useToast.js            # Toast notification queue
      useApiClient.js        # NEW: Hook wrapping loggedFetch with auth context
    contexts/
      index.js
      AuthContext.jsx         # Auth provider wrapping useAuth
      WebSocketContext.jsx    # NEW: WebSocket provider (shared socket instance)
      NotificationContext.jsx # NEW: Toast/notification provider
    package.json

  packer-app/                # Packer station application
    src/
      main.jsx               # Entry point with context providers
      App.jsx                 # Root component - orchestration layer
      components/
        LoginScreen.jsx
        Sidebar.jsx
        ItemsToPackTable.jsx
        CurrentBoxTable.jsx
        PackedBoxesTable.jsx
        modals/               # NEW: modals directory (split from single Modals.jsx)
          ReleaseToteModal.jsx
          PackagingModal.jsx
          ScheduleWarningModal.jsx
          QuantityPromptModal.jsx
          ItemNotFoundModal.jsx
          ViewContentsModal.jsx
          HelpModal.jsx
          ActivityLogModal.jsx
          ActivityLogDetailModal.jsx
          MessageModal.jsx    # NEW: extracted from inline JSX in App.jsx
        SettingsModal.jsx
        LoadingOverlay.jsx
        ToastContainer.jsx
        PauseOverlay.jsx
      utils/
        barcode.js
        formatters.js
        validation.js
        handlers.js
        logging.js
    hooks/
      index.js
      usePackerSession.js
      usePicklistManagement.js
      useBoxManagement.js
      useItemScanning.js
    vite.config.js
    package.json

  supervisor-app/            # Supervisor dashboard application
    src/
      main.jsx               # Entry point with context providers
      App.jsx                 # Root component - orchestration layer
      components/
        LoginScreen.jsx
        Sidebar.jsx
        Dashboard.jsx
        StationCard.jsx
        modals/               # NEW: modals directory (split from single Modals.jsx)
          SendMessageModal.jsx
          HelpRequestModal.jsx
          UserManagementModal.jsx
          StaffingCalculatorModal.jsx
          SettingsModal.jsx
    hooks/
      index.js
      useSupervisorSession.js
      useStationMonitoring.js
      useSupervisorSettings.js
      useUserManagement.js
      useStaffingCalculator.js
    vite.config.js
    package.json
```

### Key Structural Changes from POC

1. **Modal decomposition**: The POC packs 10+ modal components into a single `Modals.jsx` barrel file in each app. Production splits each modal into its own file under a `modals/` directory for independent testing and lazy loading.

2. **WebSocket event constants**: The POC uses string literals for event names scattered across hooks. Production adds `packages/shared/src/websocket/events.js` as the single source of truth for all event names and documented payload shapes.

3. **Error boundary addition**: The POC has no React error boundaries. Production adds `ErrorBoundary` in the shared package, wrapping each app's root and individual route-level components.

4. **Centralized API endpoints**: The POC constructs URLs inline. Production adds `endpoints.js` mapping logical operation names to URL patterns, making API surface changes single-point edits.

5. **Context providers for WebSocket and Notifications**: The POC creates WebSocket connections inside individual hooks (usePackerSession, useStationMonitoring) and passes toast functions via props. Production lifts these to context providers for consistent lifecycle management and avoidance of prop drilling.

6. **Message modal extraction**: The POC renders the packer message modal as raw inline JSX (~60 lines) inside App.jsx. Production extracts it to `MessageModal.jsx`.

---

## 2. Component Architecture

### 2.1 Packer App

The packer app follows a **flat composition** pattern where the root `App.jsx` orchestrates all state through custom hooks and renders the main layout plus modals.

**Root Component (`App.jsx`)**:

- Receives all state from four custom hooks: `usePackerSession`, `usePicklistManagement`, `useBoxManagement`, `useItemScanning`
- Delegates event handling to `createHandlers` factory (from `utils/handlers.js`)
- Renders three layout zones: Sidebar (scan inputs + order details + actions), Main Content (three tables), and Modal overlay layer

**Production improvements**:

- Wrap `App` inside `<NotificationProvider>` and `<WebSocketProvider>` in `main.jsx` to remove toast prop drilling
- Add `<ErrorBoundary>` around the entire app with a fallback UI that offers session recovery
- Extract computed values (totalItemsCount, itemsPackedCount, itemsRemainingCount) into a `useMemo` to prevent recalculation on every render
- Add `React.lazy` for modal components with `<Suspense>` fallback, since modals are infrequently rendered
- Add `aria-live` region for toast container so screen readers announce notifications

**Component Hierarchy**:

```
<ErrorBoundary>
  <NotificationProvider>
    <WebSocketProvider>
      <App>
        <LoginScreen />          (conditional)
        <PauseOverlay />         (conditional)
        <div.main-layout>
          <Sidebar />
          <main>
            <ItemsToPackTable />
            <CurrentBoxTable />
            <PackedBoxesTable />
          </main>
        </div>
        <Suspense>               (lazy-loaded modals)
          <ReleaseToteModal />
          <PackagingModal />
          ...etc
        </Suspense>
        <ToastContainer />
        <LoadingOverlay />
      </App>
    </WebSocketProvider>
  </NotificationProvider>
</ErrorBoundary>
```

### 2.2 Supervisor App

The supervisor app follows the same flat composition pattern but with a simpler structure focused on real-time monitoring.

**Root Component (`App.jsx`)**:

- Uses five custom hooks: `useSupervisorSession`, `useStationMonitoring`, `useSupervisorSettings`, `useUserManagement`, `useStaffingCalculator`
- Renders login screen or dashboard based on auth state
- Dashboard shows a grid of `StationCard` components updated in real-time via WebSocket

**Production improvements**:

- Replace the manual DOM toast (`utils/toast.js` creates/removes DOM elements directly) with the shared `useToast` hook from `@packing/shared/hooks` wrapped in a `NotificationProvider`
- Add `<ErrorBoundary>` wrapping the dashboard to prevent a single station card error from crashing the entire view
- Memoize `StationCard` with `React.memo` since station data updates arrive frequently but only change individual stations
- Add `useMemo` for `displayedSessions` filtering
- Add `aria-live="polite"` to the stations grid for accessibility

**Component Hierarchy**:

```
<ErrorBoundary>
  <NotificationProvider>
    <WebSocketProvider>
      <App>
        <LoginScreen />          (conditional: not logged in)
        <div.main-layout>        (conditional: logged in)
          <Sidebar />
          <Dashboard>
            <StationCard />      (repeated per station)
          </Dashboard>
        </div>
        <Suspense>
          <SendMessageModal />
          <HelpRequestModal />
          <UserManagementModal />
          <StaffingCalculatorModal />
          <SettingsModal />
        </Suspense>
      </App>
    </WebSocketProvider>
  </NotificationProvider>
</ErrorBoundary>
```

---

## 3. State Management Patterns

### 3.1 Contexts

Production uses three shared React contexts:

**AuthContext** (exists in POC, enhanced):

- Stores: `isLoggedIn`, `username`, `userId`, `roles`, `accessToken`
- Methods: `login(credentials)`, `logout()`, `refreshToken()`
- Enhancement: Add `roles` field to support role-based rendering, add `refreshToken()` for Azure AD token renewal
- Both apps consume this instead of managing their own auth state in separate hooks

**WebSocketContext** (new):

- Stores: `socket` (Socket.IO instance), `isConnected`, `connectionError`
- Methods: `emit(event, data)`, `on(event, handler)`, `off(event, handler)`
- Rationale: The POC creates separate socket instances in `usePackerSession` and `useStationMonitoring`. A single context provider ensures one connection per app instance, proper cleanup on unmount, and shared connection status
- The provider accepts `autoConnect` and `role` props to configure behavior per app

**NotificationContext** (new):

- Stores: `toasts[]` (notification queue)
- Methods: `showToast(message, type, duration)`, `hideToast(id)`, `clearAll()`
- Rationale: The POC passes `showToast` through 4+ levels of props and handler factories. Context eliminates this drilling

### 3.2 Custom Hooks Architecture

Each major domain concern is encapsulated in a custom hook. The hook receives dependencies via a config object and returns both state and action methods.

**Packer App Hooks**:

| Hook                    | Responsibility                                                  | State Shape                                                                                                                |
| ----------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `usePackerSession`      | Login/logout, WebSocket registration, status emission, messages | `{ isLoggedIn, username, userId, computerName, accessToken, isOutOfWork, isMaintenance, sessionCounters, packerMessages }` |
| `usePicklistManagement` | Load/clear picklists, item list management                      | `{ items, currentPicklist, companyName, deliveryNumber, shipDate, shippingMethod, customerNumber }`                        |
| `useBoxManagement`      | Current box items, close box flow, unbox, packaging modals      | `{ currentBox, boxes, closingBox, packagingPartNumber, modalStates }`                                                      |
| `useItemScanning`       | Barcode scan, item matching, quantity prompts                   | `{ itemScanInput, showQuantityPrompt, quantityPromptItem, showItemNotFoundModal }`                                         |

**Supervisor App Hooks**:

| Hook                    | Responsibility                                               | State Shape                                                      |
| ----------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| `useSupervisorSession`  | Login/logout, user list fetch, token init                    | `{ isLoggedIn, username, userId, supervisorUsers, accessToken }` |
| `useStationMonitoring`  | WebSocket connection, station data, help requests, messaging | `{ sessions, helpRequests, socketRef }`                          |
| `useSupervisorSettings` | Settings CRUD, countdown timer, rate target                  | `{ hideOfflineSessions, rateTarget, cutoffTime, timeRemaining }` |
| `useUserManagement`     | User CRUD for admin panel                                    | `{ users, showUserForm, userFormData }`                          |
| `useStaffingCalculator` | Capacity planning calculations                               | `{ dailyItems, workHours, defaultRate, staffingResults }`        |

**Production Hook Improvements**:

1. **Reduce dependency injection verbosity**: The POC passes 10-15 properties to each hook via a `dependencies` object. Production should use context consumption inside hooks (e.g., `useContext(WebSocketContext)` inside `usePackerSession` instead of receiving `socket` via props).

2. **Add `useReducer` for complex state**: `useBoxManagement` manages 10+ pieces of related state (currentBox, boxes, closingBox, showPackagingModal, packagingPartNumber, showScheduleWarningModal, incompleteSchedules, selectedBox, showViewContentsModal, nextBoxId, nextInnerBoxSuffix). Production should use `useReducer` with typed actions:

   ```
   Actions: ADD_ITEM_TO_BOX, REMOVE_ITEM_FROM_BOX, CLOSE_BOX_START,
            CLOSE_BOX_SUCCESS, CLOSE_BOX_FAILURE, SHOW_PACKAGING_MODAL,
            SHOW_SCHEDULE_WARNING, UNBOX_SUCCESS, SET_SELECTED_BOX
   ```

3. **Deduplicate `getItemKey` helper**: This function is copy-pasted across `usePicklistManagement.js`, `useBoxManagement.js`, `useItemScanning.js`, and `handlers.js`. Production moves it to `@packing/shared/src/utils/item-keys.js`.

4. **localStorage hook stability**: The POC `useLocalStorage` hook writes to localStorage on every render cycle via `useEffect`. Production should debounce writes and handle storage quota errors gracefully.

### 3.3 Data Flow

```
[WebSocket Server]
      |
  station-update / help-request / supervisor-message
      |
[WebSocketContext] -----> [useStationMonitoring] -----> [Dashboard / StationCard]
      |
[usePackerSession] -----> emits: register-station, station-status, out-of-work,
                           maintenance, request-help, acknowledge-message
      |
[usePicklistManagement] <--- REST API (MES proxy) ---> [Backend /api/services/...]
      |
[useBoxManagement] <--- REST API (close-box, unpack) ---> [Backend /api/services/...]
      |
[useItemScanning] -----> updates items[] and currentBox[] in parent hooks
```

---

## 4. API Client Design and Error Handling

### 4.1 HTTP Client (`loggedFetch`)

The POC `loggedFetch` function wraps `fetch()` with timing, optional logging to the activity-logs endpoint, and basic error propagation. Production enhancements:

**Retry with exponential backoff**:

- Retry on 5xx and network errors, up to 3 attempts
- Exponential backoff: 1s, 2s, 4s
- Do not retry on 4xx (client errors) or POST requests that may not be idempotent (except explicitly marked safe ones)

**Request/Response interceptors**:

- Before-request interceptor: Inject `Authorization` header from `AuthContext`, inject `Ocp-Apim-Subscription-Key` when configured
- After-response interceptor: On 401, attempt token refresh via `getAccessToken()`, then retry once
- Error interceptor: On network failure, check navigator.onLine and show appropriate toast

**Request timeout**:

- Add AbortController with configurable timeout (default 30s, configurable per request)
- Critical operations like close-box get longer timeouts (60s)

**Centralized endpoint definitions** (`endpoints.js`):

```
PICKLIST_DETAILS: (params) => `/api/services/packing/v1/picklist-details?${params}`
CLOSE_BOX: '/api/services/packing/v1/close-box'
RELEASE_TOTE: (toteId) => `/api/services/picklistvoice/v2/totes/${toteId}/release`
RFID_LABEL: (packageId, workstation) => `/api/services/packing/v1/rfid-details/${packageId}/workstations/${workstation}`
PACKING_LIST_LABEL: (packageId, workstation) => `/api/services/packing/v1/packing-list-details/${packageId}/workstations/${workstation}`
PACKING_LABEL: (packageId, workstation) => `/api/services/packing/v1/packing-label-details/${packageId}/workstations/${workstation}`
INNER_LABEL: (workstation) => `/api/services/packing/v1/inner-label/workstations/${workstation}`
UNPACK: (packageId) => `/api/services/packing/v1/unpack/${packageId}`
TOTE_CLOSE: (toteId) => `/api/services/packing/v1/totes/${toteId}/close`
USERS: '/api/users'
AUTH_LOGIN: '/auth/login'
AZURE_TOKEN: '/api/azure-token'
ACTIVITY_LOGS: '/api/logs/activity'
API_LOGS: '/api/activity-logs'
USER_SETTINGS: (username) => `/api/user-settings/${username}`
REPORT_ISSUE: '/api/report-issue'
```

### 4.2 Authentication Token Management

The POC fetches Azure AD tokens via `/api/azure-token` (a backend proxy that hides credentials). Production enhancements:

- Add proactive token renewal: Schedule refresh 5 minutes before expiry using `setTimeout`
- Store token expiry in memory (not localStorage) to avoid XSS exposure
- On token fetch failure, queue up to 3 retry attempts before showing auth error to user
- Clear token cache on logout

### 4.3 Error Classification

All API errors are classified into user-facing categories:

| HTTP Status | Category   | User Message                                   | Action                                          |
| ----------- | ---------- | ---------------------------------------------- | ----------------------------------------------- |
| 400         | Validation | "Invalid request: {detail}"                    | Show toast, no retry                            |
| 401         | Auth       | "Session expired, reconnecting..."             | Auto-refresh token, retry once                  |
| 403         | Permission | "You don't have permission for this action"    | Show toast                                      |
| 404         | Not Found  | "{Entity} not found"                           | Show toast                                      |
| 409         | Conflict   | "This action conflicts with another operation" | Show toast                                      |
| 429         | Rate Limit | "Too many requests, please wait"               | Show toast, auto-retry after Retry-After header |
| 5xx         | Server     | "Server error, retrying..."                    | Auto-retry with backoff                         |
| Network     | Network    | "Connection lost. Check network."              | Show persistent banner                          |

---

## 5. WebSocket Client Design

### 5.1 Connection Management

The POC has two different WebSocket patterns:

- **Packer app**: Uses `useWebSocket` hook (from shared) which creates a Socket.IO client with auto-reconnect
- **Supervisor app**: Uses `createSocketConnection` factory (from shared) which creates a raw Socket.IO client with manual event binding

Production unifies these under a `WebSocketProvider` context:

```
WebSocketProvider({url, role, autoConnect, children})
  - Creates one Socket.IO connection per app instance
  - Configures reconnection: { reconnectionDelay: 1000, reconnectionDelayMax: 5000, reconnectionAttempts: Infinity }
  - Exposes: { socket, isConnected, connectionError, emit, on, off }
  - On connect: emits 'register-station' (packer) or 'login' (supervisor) based on role prop
  - On disconnect: updates isConnected, optionally shows reconnection toast
  - On reconnect: re-emits registration to restore server-side state
```

### 5.2 WebSocket Event Contracts

The POC uses string literals for event names. Production defines them in `packages/shared/src/websocket/events.js`:

**Client-to-Server Events**:

```
REGISTER_STATION = 'register-station'
  Payload: { stationId: string, packerName: string, currentUser: string, userRole: 'Packer' | 'Supervisor' }

STATION_STATUS = 'station-status'
  Payload: { stationId: string, itemsPacked: number, boxesPacked: number, picklistsLoaded: number }

REQUEST_HELP = 'request-help'
  Payload: { message: string }

OUT_OF_WORK = 'out-of-work'
  Payload: { stationId: string, outOfWork: boolean }

MAINTENANCE = 'maintenance'
  Payload: { stationId: string, maintenance: boolean }

ACKNOWLEDGE_MESSAGE = 'acknowledge-message'
  Payload: { stationId: string }

SUPERVISOR_MESSAGE = 'supervisor-message'
  Payload: { username: string, message: string, from: string, timestamp: string (ISO 8601) }

CLEAR_HELP = 'clear-help'
  Payload: { username: string }

LOGIN = 'login'
  Payload: { username: string, userId: number | null, userRole: string }

GET_ALL_SESSIONS = 'get-all-sessions'
  Payload: (none)
```

**Server-to-Client Events**:

```
STATION_UPDATE = 'station-update'
  Payload: Array<{
    stationId: string, username: string, currentUser: string,
    status: 'active' | 'idle' | 'maintenance' | 'out-of-work' | 'needs-help',
    itemsPacked: number, boxesPacked: number, itemsPerMin: number,
    login_time: string, logout_time: string | null,
    socketId: string | null, computerName: string,
    first_name: string, last_name: string,
    needs_help: boolean,
    active_time: number, maintenance_time: number, out_of_work_time: number
  }>

SUPERVISOR_MESSAGE = 'supervisor-message' (received by packer)
  Payload: { message: string, from: string, timestamp: string }

HELP_REQUEST = 'help-request'
  Payload: { username: string, message: string, timestamp: string }

LOGIN_BLOCKED = 'login-blocked'
  Payload: (none)
```

### 5.3 Connection Resilience

- Socket.IO auto-reconnection with Infinity attempts
- On reconnect, automatically re-register station (packer) or re-request session list (supervisor)
- Visual connection status indicator in app chrome (green dot = connected, red = disconnected with "Reconnecting..." text)
- If disconnected > 30 seconds, show persistent banner

---

## 6. Shared Library Structure

The `@packing/shared` package exports are organized via `package.json` exports map:

```json
{
  "exports": {
    ".": "./src/index.js",
    "./api": "./src/api/client.js",
    "./api/endpoints": "./src/api/endpoints.js",
    "./auth": "./src/api/auth.js",
    "./websocket": "./src/websocket/client.js",
    "./websocket/events": "./src/websocket/events.js",
    "./errors": "./src/errors/error-reporter.js",
    "./hooks": "./hooks/index.js",
    "./contexts": "./contexts/index.js",
    "./utils": "./src/utils/index.js"
  }
}
```

**Shared utilities to consolidate from POC**:

1. `getItemKey(item)` - duplicated 4 times across packer hooks and handlers. Move to `@packing/shared/src/utils/item-keys.js`
2. `formatDateTime(dateString)` - duplicated in StationCard and various modals. Move to `@packing/shared/src/utils/formatters.js`
3. Date formatting logic in `usePicklistManagement` (MM-DD-YYYY) - already exists in `packer-app/src/utils/formatters.js` as `formatShipDate`. Promote to shared.
4. Barcode detection (`detectBarcodeType`, `buildApiUrl`, `getHttpMethodForIdType`) - currently in packer-app utils but could be shared if other apps need barcode scanning

---

## 7. Error Boundary Strategy

### 7.1 Global Error Boundary

Each app wraps its root in an `ErrorBoundary` component:

```jsx
<ErrorBoundary
  fallback={<ErrorFallbackScreen onRetry={() => window.location.reload()} />}
  onError={(error, errorInfo) => reportError(error, errorInfo)}
>
  <App />
</ErrorBoundary>
```

The `ErrorFallbackScreen` shows:

- Error summary (sanitized, no stack traces in production)
- "Reload Application" button
- "Report Issue" link (sends error to backend)

### 7.2 Component-Level Error Boundaries

Critical sections get their own boundaries:

- **Packer tables**: Each of `ItemsToPackTable`, `CurrentBoxTable`, `PackedBoxesTable` wrapped individually so a rendering error in one table does not crash the others
- **Supervisor station grid**: The `Dashboard` component wraps each `StationCard` in an error boundary so a malformed station data payload does not take down the entire dashboard
- **Modals**: Each lazily-loaded modal wrapped in Suspense + ErrorBoundary

### 7.3 Error Reporting (Addressing Known Issue)

The POC's `/api/report-issue` endpoint only logs errors to console. Production addresses this:

**Frontend side**:

- `error-reporter.js` in shared package sends structured error reports:
  ```
  {
    timestamp: ISO string,
    app: 'packer-app' | 'supervisor-app',
    username: string,
    stationId: string,
    error: { message, stack, componentStack },
    context: { url, userAgent, screenSize },
    severity: 'error' | 'warning' | 'critical'
  }
  ```
- Errors are batched (max 5 per 10-second window) to prevent flood
- Network errors during reporting are silently dropped (no recursive error reporting)

**Backend coordination needed**:

- Coordinate with `design-backend` to create an `ErrorReports` database table
- The `/api/report-issue` endpoint should persist to the database instead of just logging to console
- Add a retrieval endpoint for supervisors to view recent errors

---

## 8. Build and Bundling Configuration (Vite)

### 8.1 Packer App Vite Config

```js
// vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  envDir: path.resolve(__dirname, '../../'),
  base: '/',
  server: { port: 5173 },
  define: {
    __COMPUTER_NAME__: JSON.stringify(process.env.COMPUTERNAME || 'Unknown'),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '0.0.0'),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  build: {
    outDir: 'dist',
    sourcemap: true, // Enable source maps for production error reporting
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          socketio: ['socket.io-client'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './vitest.setup.js',
    coverage: {
      reporter: ['text', 'lcov'],
      exclude: ['node_modules/', 'vitest.setup.js'],
    },
  },
});
```

### 8.2 Supervisor App Vite Config

```js
export default defineConfig({
  plugins: [react()],
  base: '/supervisor/', // Deployed under /supervisor/ path
  envDir: path.resolve(__dirname, '../../'),
  server: { port: 5174 },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          socketio: ['socket.io-client'],
          charts: ['recharts'],
        },
      },
    },
  },
});
```

### 8.3 Build Pipeline

The Docker multi-stage build:

1. Stage 1 (builder): `npm ci` then `npm run build:packer` and `npm run build:supervisor`
2. Packer app builds to `/app/packages/packer-app/dist/` (served at `/`)
3. Supervisor app builds to `/app/packages/supervisor-app/dist/` (served at `/supervisor/`)
4. Stage 2 (production): nginx serves static files, proxies `/api`, `/auth`, `/health`, `/socket.io` to Node.js backend on port 3002

### 8.4 Environment Variables

Frontend apps consume these via `import.meta.env`:

```
VITE_API_BASE_URL          # Backend API base URL (empty string for same-origin)
VITE_AZURE_SUBSCRIPTION_KEY # Azure API Management subscription key (optional)
VITE_WS_URL                # WebSocket server URL (defaults to window.location.origin)
VITE_APP_VERSION           # Injected at build time
```

---

## 9. Accessibility Considerations

The warehouse environment has specific accessibility needs: bright lighting, potential glove usage (larger touch targets), noisy environments (visual feedback over audio), and rapid task switching.

### 9.1 Touch Target Sizing

- All interactive elements (buttons, links, inputs) have minimum 44x44px touch targets per WCAG 2.1
- The POC sidebar buttons are already reasonably sized; production ensures consistent minimum sizing
- Scanner input fields get extra-large touch targets (full sidebar width, 48px height)

### 9.2 Color and Contrast

- Status colors (active green, maintenance yellow, needs-help red) meet WCAG AA contrast ratios
- Performance color coding in StationCard (red/blue/green backgrounds) must use text that contrasts against those backgrounds -- the POC uses dark text on light tinted backgrounds which is acceptable
- Do not rely solely on color to convey status; include text labels (the POC already does this with status badge text)

### 9.3 Keyboard Navigation

- All modals trap focus and support Escape to close
- Tab order follows visual layout (sidebar then main content)
- Scanner inputs receive focus automatically based on application state (picklist loaded or not)

### 9.4 Screen Reader Support

- Toast container uses `aria-live="assertive"` for error toasts, `aria-live="polite"` for info/success
- Status changes emit `aria-live` announcements
- Tables use proper `<table>`, `<thead>`, `<tbody>`, `<th scope>` markup (the POC already does this)
- Modal dialogs use `role="dialog"` and `aria-modal="true"`
- Loading overlay uses `role="status"` with `aria-busy="true"`

### 9.5 Responsive Design

- Packer app: Optimized for fixed workstation monitors (typically 1920x1080 or tablet-sized)
- Sidebar is fixed-width left panel; main content fills remaining space
- Tables use horizontal scroll on narrow viewports rather than reflowing
- Supervisor dashboard: Station cards in CSS grid with `auto-fill, minmax(300px, 1fr)` for responsive layout across monitor sizes
- Modals center with max-width constraints and vertical scroll for content overflow

---

## 10. Cross-Domain Coordination Requirements

### With design-backend

- **Error persistence**: The `/api/report-issue` endpoint must be updated to persist error reports to a new `ErrorReports` table instead of just console.log. Frontend will send structured payloads as defined in Section 7.3.
- **REST API contracts**: Frontend consumes these backend endpoints and assumes the response shapes documented in the POC. Any changes to response formats must be coordinated.
- **WebSocket event schemas**: The event contracts in Section 5.2 must match the server-side socket-handlers.js implementation. Both sides should import event name constants from the shared package.

### With design-security

- **Token storage**: Access tokens stored in memory only (not localStorage). The `AuthContext` holds the current token.
- **CORS**: Production CORS must restrict origins to the known frontend domains (not `*` as in POC).
- **Login flow**: Current POC uses username-only login (no password). Coordinate on whether production adds proper authentication or maintains the existing pattern with rate limiting.

### With design-infrastructure

- **Nginx routing**: Frontend expects nginx to serve packer-app at `/` and supervisor-app at `/supervisor/`, with proxy rules for `/api/*`, `/auth/*`, `/health/*`, and `/socket.io/*` to the Node.js backend.
- **Static asset caching**: Vite produces content-hashed filenames; nginx should serve with long cache headers (1 year) for hashed assets and no-cache for `index.html`.
- **Source maps**: Production builds include source maps (not served to clients, but available for error reporting tools).
