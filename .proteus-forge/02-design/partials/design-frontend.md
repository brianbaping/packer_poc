# Frontend Architecture Design -- IS Packer Production

## 1. Overview

The IS Packer production frontend consists of three npm workspace packages:

- **packages/packer-app** -- React SPA for packer workstations (barcode scanning, box management, picklist workflow)
- **packages/supervisor-app** -- React SPA for supervisor dashboards (station monitoring, messaging, staffing, user management)
- **packages/shared** -- Shared library exporting hooks, utilities, API client, WebSocket client, types, and contexts

Both SPAs are built with Vite and served from a single container alongside the Node.js backend. The packer app is served at the root path `/`, and the supervisor app at `/supervisor/`.

---

## 2. TypeScript Migration Strategy

### Decision: Migrate from JSX to TSX

The POC uses plain JavaScript (`.jsx` / `.js` files). The production system will use TypeScript (`.tsx` / `.ts`) throughout all three packages.

**Migration approach:**

1. **Shared package first** -- Define all shared types, interfaces, and enums. This becomes the single source of truth for API response shapes, WebSocket event payloads, entity models, and hook return types.
2. **Packer app second** -- Migrate hooks, utilities, then components. Hooks carry the most complex state; typing them first ensures component props are well-typed.
3. **Supervisor app third** -- Follows the same pattern. With shared types already defined, this migration is largely mechanical.

**Key type definitions to create in `packages/shared/src/types/`:**

```
types/
  index.ts              -- Barrel export
  api.ts                -- API response types, request payloads
  auth.ts               -- AuthState, AuthContextValue, User, Role
  barcode.ts            -- BarcodeType, BarcodeDetectionResult
  box.ts                -- Box, BoxItem, CloseBoxPayload, CloseBoxResponse
  picklist.ts           -- PicklistItem, PicklistResponse, PicklistState
  session.ts            -- PackerSession, SupervisorSession, SessionCounters
  settings.ts           -- PackerSettings, SupervisorSettings, ColumnVisibility
  station.ts            -- StationData, StationStatus, StationMetrics
  toast.ts              -- Toast, ToastType
  websocket.ts          -- WebSocket event names enum, event payload types
```

**`strict` mode** will be enabled in all `tsconfig.json` files. Each package gets its own `tsconfig.json` extending a shared root config.

---

## 3. Component Architecture

### 3.1 Packer App Component Hierarchy

```
App.tsx
  |-- LoginScreen.tsx
  |-- PauseOverlay.tsx (Out of Work / Maintenance)
  |-- MainLayout.tsx
  |   |-- Sidebar.tsx
  |   |   |-- PicklistScanInput.tsx
  |   |   |-- ItemScanInput.tsx
  |   |   |-- OrderDetails.tsx
  |   |   |-- SessionCounters.tsx
  |   |   |-- ActionButtons.tsx
  |   |-- MainContent.tsx
  |       |-- ItemsToPackTable.tsx
  |       |-- CurrentBoxTable.tsx
  |       |-- PackedBoxesTable.tsx
  |-- ModalHost.tsx (centralized modal rendering)
  |   |-- ReleaseToteModal.tsx
  |   |-- PackagingModal.tsx
  |   |-- ScheduleWarningModal.tsx
  |   |-- QuantityPromptModal.tsx
  |   |-- ItemNotFoundModal.tsx
  |   |-- ViewContentsModal.tsx
  |   |-- HelpModal.tsx
  |   |-- ActivityLogModal.tsx
  |   |-- ActivityLogDetailModal.tsx
  |   |-- SettingsModal.tsx
  |   |-- MessageListModal.tsx
  |-- ToastContainer.tsx
  |-- LoadingOverlay.tsx
  |-- ErrorBoundary.tsx (NEW)
```

**Key changes from POC:**

- Extract `MainLayout` to isolate the sidebar+content grid from top-level App state
- Introduce `ModalHost` -- a single component that owns all modal visibility state and renders the active modal. This replaces the POC pattern of scattering 12+ conditional modal renders in App.tsx
- Extract `OrderDetails`, `SessionCounters`, and `ActionButtons` from the monolithic `Sidebar`
- Add `ErrorBoundary` at the App level and around `MainContent`

### 3.2 Supervisor App Component Hierarchy

```
App.tsx
  |-- LoginScreen.tsx
  |-- MainLayout.tsx
  |   |-- Sidebar.tsx
  |   |   |-- StationStatistics.tsx
  |   |   |-- CountdownTimer.tsx
  |   |   |-- ActionButtons.tsx
  |   |-- Dashboard.tsx
  |       |-- StationGrid.tsx
  |           |-- StationCard.tsx
  |               |-- StationHeader.tsx
  |               |-- StationMetrics.tsx
  |               |-- StationInfo.tsx
  |-- ModalHost.tsx
  |   |-- SendMessageModal.tsx
  |   |-- HelpRequestModal.tsx
  |   |-- UserManagementModal.tsx
  |   |-- StaffingCalculatorModal.tsx
  |   |-- SettingsModal.tsx
  |-- ToastContainer.tsx (shared component from packages/shared)
  |-- ErrorBoundary.tsx (NEW)
```

**Key changes from POC:**

- Break the monolithic `StationCard` into sub-components for header, metrics, and info
- The POC supervisor app uses a standalone `showToast` utility function (not React state-driven). Production will use the shared `useToast` hook for consistency
- Add `StationGrid` layout component to handle responsive grid logic separately from data

### 3.3 Shared Component Library

The shared package will export reusable UI-agnostic components:

```
packages/shared/
  src/
    components/
      ErrorBoundary.tsx       -- Centralized error boundary with fallback UI
      LoadingSpinner.tsx      -- Consistent loading indicator
      Modal.tsx               -- Base modal component (overlay + content + focus trap)
      ToastContainer.tsx      -- Toast notification renderer
      ProtectedRoute.tsx      -- Route guard checking auth state (NEW)
    hooks/
      useAuth.ts              -- Auth state management
      useLocalStorage.ts      -- localStorage with JSON serialization
      useToast.ts             -- Toast notification state
      useWebSocket.ts         -- Socket.IO connection lifecycle
      useFocusTrap.ts         -- Trap focus within modals (NEW)
      useOnlineStatus.ts      -- Network connectivity detection (NEW)
    contexts/
      AuthContext.tsx          -- Auth provider and consumer
      ToastContext.tsx         -- App-wide toast provider (NEW)
    api/
      client.ts               -- HTTP client with interceptors
      auth.ts                 -- Token management
    websocket/
      client.ts               -- Socket.IO factory
    types/
      ...                     -- All shared type definitions
    utils/
      formatters.ts           -- Date, number formatting
      validation.ts           -- Input validation functions
```

---

## 4. State Management Strategy

### Decision: React hooks + Context -- No Redux/Zustand

The POC uses only React hooks and local state with no global state library. This is appropriate for the application's complexity. The production system will maintain this approach with improved structure.

### 4.1 State Categories

| Category | Strategy | Scope |
|----------|----------|-------|
| Auth state | `AuthContext` | App-wide |
| Toast notifications | `ToastContext` | App-wide |
| WebSocket connection | Custom hook (per-app) | App-wide |
| Session data (counters, status) | Custom hook | App component |
| Picklist data | Custom hook + localStorage | Packer app |
| Box management | Custom hook + localStorage | Packer app |
| Item scanning | Custom hook (ephemeral) | Packer app |
| Station monitoring | Custom hook | Supervisor app |
| Settings | Custom hook + localStorage + API sync | Per-app |
| Modal visibility | `useReducer` in ModalHost | Per-app |
| Form inputs | `useState` (local) | Per-component |

### 4.2 Hook Architecture -- Packer App

```
usePackerSession(deps)        -- Login/logout, WebSocket station registration, work status, counters, messages
usePicklistManagement(deps)   -- Load picklist, parse items, localStorage persistence
useBoxManagement(deps)        -- Box CRUD, close box API, print labels, localStorage persistence
useItemScanning(deps)         -- Barcode item lookup, quantity prompt, pack logic
useActivityLog(deps)          -- Activity log fetch, filter, paginate, export (NEW -- extracted from App.tsx)
useModalManager()             -- Centralized modal state via useReducer (NEW)
```

**Improvement from POC:** In the POC, `App.jsx` manages 30+ pieces of state directly. The production design extracts activity log state and modal visibility into dedicated hooks, reducing App.tsx to pure orchestration.

### 4.3 Hook Architecture -- Supervisor App

```
useSupervisorSession(deps)    -- Login/logout, token init, user list
useStationMonitoring(deps)    -- WebSocket station-update and help-request listeners
useSupervisorSettings(deps)   -- Settings CRUD with localStorage + API sync
useUserManagement(deps)       -- User CRUD operations
useStaffingCalculator(deps)   -- Capacity planning calculations
useModalManager()             -- Centralized modal state (NEW -- shared with packer)
```

### 4.4 Context Design

**AuthContext:**
```typescript
interface AuthContextValue {
  isLoggedIn: boolean;
  username: string | null;
  userId: number | null;
  accessToken: string | null;
  login: (userId: number) => Promise<void>;
  logout: () => void;
}
```

**ToastContext (NEW):**
```typescript
interface ToastContextValue {
  toasts: Toast[];
  showToast: (message: string, type: ToastType, duration?: number) => number;
  hideToast: (id: number) => void;
  clearAll: () => void;
}
```

The POC's supervisor app uses a bare `showToast` function outside React state. Production will use `ToastContext` in both apps for consistent notification behavior.

---

## 5. WebSocket Integration Architecture

### 5.1 useWebSocket Hook (Shared)

The shared `useWebSocket` hook manages the Socket.IO connection lifecycle. Production improvements:

```typescript
interface UseWebSocketOptions {
  autoConnect?: boolean;
  reconnection?: boolean;
  reconnectionAttempts?: number;
  reconnectionDelay?: number;
  auth?: Record<string, string>;  // NEW: pass JWT token on connect
}

interface UseWebSocketReturn {
  socket: Socket | null;
  isConnected: boolean;
  connectionError: string | null;
  emit: (event: string, data: unknown) => void;
  on: (event: string, handler: (...args: unknown[]) => void) => (() => void) | undefined;
  off: (event: string, handler: (...args: unknown[]) => void) => void;
}
```

**Production changes:**
- Add `auth` option to pass JWT token during Socket.IO handshake (the POC does not authenticate WebSocket connections)
- Add typed event names via an enum to prevent typo errors
- Add reconnection backoff with exponential delay
- Add heartbeat/ping monitoring to detect zombie connections

### 5.2 WebSocket Event Type Safety

```typescript
enum PackerEvents {
  REGISTER_STATION = 'register-station',
  STATION_STATUS = 'station-status',
  REQUEST_HELP = 'request-help',
  OUT_OF_WORK = 'out-of-work',
  MAINTENANCE = 'maintenance',
  SUPERVISOR_MESSAGE = 'supervisor-message',
  LOGIN_BLOCKED = 'login-blocked',
  ACKNOWLEDGE_MESSAGE = 'acknowledge-message',
}

enum SupervisorEvents {
  LOGIN = 'login',
  STATION_UPDATE = 'station-update',
  HELP_REQUEST = 'help-request',
  SUPERVISOR_MESSAGE = 'supervisor-message',
  CLEAR_HELP = 'clear-help',
  GET_ALL_SESSIONS = 'get-all-sessions',
}
```

### 5.3 usePackerSession WebSocket Integration

The packer app's WebSocket flow:

1. User logs in via LoginScreen
2. `usePackerSession` calls `socket.connect()` (autoConnect is false)
3. On connect, emits `register-station` with stationId, packerName, userRole
4. Listens for `supervisor-message` and `login-blocked` events
5. On status changes (out-of-work, maintenance, counter updates), emits corresponding events
6. On logout, calls `socket.disconnect()`

**Production improvements:**
- Pass JWT token in `socket.auth` on connect
- Add connection state indicator in sidebar (connected/reconnecting/disconnected)
- Debounce `station-status` emissions to prevent flooding on rapid counter changes
- Clean up all listeners in a single effect cleanup

### 5.4 useStationMonitoring WebSocket Integration

The supervisor app's WebSocket flow:

1. On login, creates socket connection via `createSocketConnection`
2. On connect, emits `login` and `get-all-sessions`
3. Listens for `station-update` (replaces entire sessions array) and `help-request` (adds to map)
4. Provides `clearHelpRequest` and `sendMessageToPacker` methods
5. On logout, disconnects socket

**Production improvements:**
- Use the shared `useWebSocket` hook instead of raw `createSocketConnection` for consistency
- Implement differential updates instead of full array replacement to reduce re-renders
- Add connection state UI feedback
- Type all event payloads

---

## 6. API Client Layer

### 6.1 HTTP Client Design

The POC uses a `loggedFetch` wrapper around native `fetch()`. Production will build a proper API client class:

```typescript
class ApiClient {
  private baseUrl: string;
  private accessToken: string | null;

  constructor(baseUrl: string);

  // Interceptors
  setAccessToken(token: string): void;
  addRequestInterceptor(fn: RequestInterceptor): void;
  addResponseInterceptor(fn: ResponseInterceptor): void;

  // HTTP methods
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;

  // Internal
  private request<T>(method: string, path: string, options?: RequestOptions): Promise<T>;
}
```

**Built-in interceptors:**
1. **Auth interceptor** -- Attaches `Authorization: Bearer <token>` and optional `Ocp-Apim-Subscription-Key` headers
2. **Logging interceptor** -- Logs API call duration when logging is enabled (replaces the POC's inline logging in `loggedFetch`)
3. **Error interceptor** -- Transforms HTTP errors into typed `ApiError` objects with status code, message, and details
4. **Retry interceptor** -- Automatic retry with exponential backoff for 5xx errors and network failures (max 3 retries). The POC has no retry logic (identified as a known issue).

### 6.2 API Error Handling

```typescript
class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  isNetworkError: boolean;
  isAuthError: boolean;
  isServerError: boolean;
}
```

All API calls will throw `ApiError` on failure, enabling consistent error handling across both apps.

### 6.3 Token Management

The POC fetches an Azure AD access token from the backend at `/api/azure-token` and caches it in memory. Production improvements:

- Token refresh will be handled automatically by the ApiClient when a 401 response is received
- Token expiry will be tracked with a 5-minute safety buffer
- Token state will be part of `AuthContext` so all components can access it
- A single `getAccessToken()` call will be awaited before the app renders (splash screen / loading state)

---

## 7. Barcode Scanning Workflow

### 7.1 Input Management

The packer app manages two scan inputs simultaneously:

1. **Picklist scan input** (`scanInputRef`) -- Accepts picklist numbers, tote IDs, package IDs, serial numbers
2. **Item scan input** (`itemScanInputRef`) -- Accepts UPC barcodes, serial numbers, item numbers for packing

**Focus management rules:**
- When no picklist is loaded, focus stays on picklist scan input
- When a picklist is loaded, focus moves to item scan input
- When a modal is open, focus is trapped within the modal (new `useFocusTrap` hook)
- After modal close, focus returns to the appropriate scan input
- On any non-input click, focus returns to the active scan input (prevents scanner "losing" focus)

### 7.2 Barcode Detection and Routing

```typescript
function detectBarcodeType(value: string): BarcodeDetectionResult {
  // Tote ID: starts with "T"
  // Picklist Number: contains pipe "|"
  // Package ID: numeric only
  // Serial Number: alphanumeric
  // Unknown: fallback
}

function buildApiUrl(value: string, idType: BarcodeIdType, baseUrl: string): string;
function getHttpMethodForIdType(idType: BarcodeIdType): 'GET' | 'POST';
```

These utilities remain largely unchanged from the POC, which handles barcode detection well. Production changes:
- Add TypeScript types for detection results
- Move barcode utilities to `packages/shared/src/utils/barcode.ts` (currently in packer-app only)
- Add validation for maximum barcode length (security hardening)

### 7.3 Picklist Loading Flow

1. User scans barcode into picklist input
2. `detectBarcodeType()` determines ID type
3. `buildApiUrl()` constructs the API endpoint
4. API call is made with Azure Bearer token
5. Response is parsed: items mapped, pre-packed boxes processed, order metadata extracted
6. State is updated: items, boxes, picklist metadata
7. Focus moves to item scan input
8. Session counter `picklistsLoaded` is incremented and emitted via WebSocket

### 7.4 Item Scanning Flow

1. User scans item barcode
2. Item is looked up by UPC, serial number, or item number
3. If quantity = 1: auto-pack immediately
4. If quantity > 1: show quantity prompt modal
5. Item is added to current box (aggregated if same item key)
6. Session counter `itemsPacked` is incremented and emitted via WebSocket
7. If all items packed: auto-trigger close box flow

---

## 8. Modal System Design

### 8.1 Base Modal Component (Shared)

```typescript
interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  size?: 'sm' | 'md' | 'lg';
  closeOnOverlayClick?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}
```

**Features:**
- Portal rendering via `ReactDOM.createPortal` to `document.body`
- Focus trap using `useFocusTrap` hook
- Escape key to close
- Overlay click to close (configurable)
- Scroll lock on body when open
- Consistent CSS class names: `modal-overlay`, `modal-content`, `modal-header`, `modal-body`, `modal-footer`

### 8.2 ModalHost Pattern

Instead of scattering modal conditionals throughout App.tsx (as in the POC), a centralized `ModalHost` component manages all modals:

```typescript
// useModalManager hook
type ModalName = 'releaseTote' | 'packaging' | 'scheduleWarning' | 'quantityPrompt' | 'settings' | ...;

interface ModalState {
  activeModal: ModalName | null;
  modalData: Record<string, unknown>;
}

function useModalManager(): {
  activeModal: ModalName | null;
  modalData: Record<string, unknown>;
  openModal: (name: ModalName, data?: Record<string, unknown>) => void;
  closeModal: () => void;
}
```

The `ModalHost` component renders only the currently active modal, using a switch/map pattern. This eliminates the POC's pattern of having 12+ independent boolean state variables for modal visibility.

---

## 9. Toast Notification System

### 9.1 Design

The POC has two different toast implementations:
- Packer app: `useToast` hook (React state-driven)
- Supervisor app: standalone `showToast` utility function (DOM-manipulation based)

**Production unification:** A single `ToastContext` + `useToast` hook in the shared package, used by both apps.

```typescript
interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
  duration: number;
  createdAt: number;
}
```

**Features:**
- Auto-dismiss with configurable duration (default 3000ms)
- Maximum 5 visible toasts at once (oldest dismissed first)
- Stacked rendering in a fixed-position container
- Slide-in / slide-out animations
- Manual dismiss via click
- Accessible: `role="alert"` with `aria-live="polite"`

---

## 10. Settings Management

### 10.1 Packer App Settings

| Setting | Type | Storage | Default |
|---------|------|---------|---------|
| `loggingEnabled` | `{ itemPacking, buttonClicking, apiPerformance, inputFields }` | localStorage | all false |
| `printingEnabled` | boolean | localStorage | true |
| `notificationsEnabled` | boolean | localStorage | true |
| `scheduleNumberWarning` | boolean | localStorage | true |
| `releaseToteMessageDuration` | number (ms) | localStorage | 3000 |
| `itemsToPackColumns` | ColumnVisibility | localStorage | all true |
| `packedItemsColumns` | ColumnVisibility | localStorage | all true |
| `packedBoxesColumns` | ColumnVisibility | localStorage | all true |

The packer settings use a multi-tab interface (System, Display, Logging, Help). All settings persist to localStorage via the `useLocalStorage` hook.

### 10.2 Supervisor App Settings

| Setting | Type | Storage | Default |
|---------|------|---------|---------|
| `cutoffTime` | string (HH:MM) | localStorage + API | "17:00" |
| `rateTarget` | number | localStorage + API | 1.00 |
| `hideOfflineSessions` | boolean | localStorage + API | false |
| `defaultPackerRate` | string | localStorage | "1.0" |

Supervisor settings have dual persistence: localStorage for immediate access + API sync for cross-session persistence. The POC loads settings from API on mount and saves on change. Production will add debouncing to the save operation (300ms) to prevent rapid API calls when adjusting sliders/inputs.

---

## 11. localStorage Persistence Strategy

### 11.1 Key Namespace

Production will namespace all localStorage keys to prevent collisions:

```
packer:<key>    -- Packer app keys
supervisor:<key> -- Supervisor app keys
shared:<key>     -- Shared keys
```

### 11.2 Persisted Data by App

**Packer app:**
- `packer:username`, `packer:userId`, `packer:computerName` -- Session identity
- `packer:packingItems` -- Current picklist items array
- `packer:currentPicklist` -- Active picklist ID
- `packer:companyName`, `packer:deliveryNumber`, `packer:shipDate`, `packer:customerNumber`, `packer:shippingMethod` -- Order metadata
- `packer:packingBoxes` -- Packed boxes array
- `packer:nextBoxId` -- Box ID counter
- `packer:loggingEnabled`, `packer:printingEnabled`, `packer:notificationsEnabled`, `packer:scheduleNumberWarning`, `packer:releaseToteMessageDuration` -- Settings
- `packer:itemsToPackColumns`, `packer:packedItemsColumns`, `packer:packedBoxesColumns` -- Column visibility

**Supervisor app:**
- `supervisor:supervisorLoggedIn`, `supervisor:supervisorUsername`, `supervisor:supervisorUserId` -- Session identity
- `supervisor:hideOfflineSessions`, `supervisor:rateTarget`, `supervisor:cutoffTime` -- Settings
- `supervisor:defaultPackerRate` -- Staffing calculator default

### 11.3 useLocalStorage Hook Improvements

```typescript
function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((prev: T) => T)) => void];
```

Production improvements over POC:
- Namespace prefix applied automatically
- Support for functional updates (`setValue(prev => ...)`) -- the POC only supports direct value setting
- Error boundary: if localStorage is full or unavailable, log warning but do not crash
- JSON serialization with type guard to prevent corrupted data from crashing the app
- Add `removeItem(key)` utility for clean logout

---

## 12. Routing

### 12.1 Packer App Routes

The packer app is a single-screen application (no React Router needed). The app state machine is:

```
LoginScreen --> MainLayout (with picklist/scanning workflow)
                     |
                     |--> PauseOverlay (Out of Work)
                     |--> PauseOverlay (Maintenance)
```

Navigation is managed by conditional rendering based on `isLoggedIn` and overlay states, not URL routes. This is appropriate for the use case (dedicated packing workstations).

### 12.2 Supervisor App Routes

The supervisor app is also a single-screen application. The app state machine is:

```
LoginScreen --> MainLayout (sidebar + dashboard grid)
```

**Future consideration:** If reporting/analytics views are added later, React Router would be introduced with routes like:
- `/supervisor/` -- Dashboard
- `/supervisor/reports` -- Reporting
- `/supervisor/settings` -- Settings page (instead of modal)

For initial production release, routing is not needed.

---

## 13. Build Tooling

### 13.1 Vite Configuration

Each app has its own Vite config. Production configurations:

**packages/packer-app/vite.config.ts:**
```typescript
export default defineConfig({
  plugins: [react()],
  envDir: path.resolve(__dirname, '../../'),
  base: '/',
  server: { port: 5173 },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          socketio: ['socket.io-client'],
        }
      }
    }
  },
  define: {
    __COMPUTER_NAME__: JSON.stringify(process.env.COMPUTERNAME || 'Unknown')
  }
});
```

**packages/supervisor-app/vite.config.ts:**
```typescript
export default defineConfig({
  plugins: [react()],
  envDir: path.resolve(__dirname, '../../'),
  base: '/supervisor/',
  server: { port: 5174 },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          socketio: ['socket.io-client'],
          recharts: ['recharts'],
        }
      }
    }
  }
});
```

### 13.2 Shared Library Build

The shared package does not need a separate build step. Both apps import directly from source via npm workspaces (the `exports` field in package.json maps paths to source files). Vite resolves these at build time.

### 13.3 Code Splitting

Manual chunks are defined for:
- `vendor` -- React and ReactDOM (large, rarely changes)
- `socketio` -- Socket.IO client (loaded on all pages)
- `recharts` -- Chart library (supervisor only)

Dynamic imports are not needed for the initial release since both apps are single-screen.

### 13.4 Environment Variables

Vite environment variables (prefixed `VITE_`):
- `VITE_API_BASE_URL` -- Backend API base URL (empty for same-origin)
- `VITE_AZURE_SUBSCRIPTION_KEY` -- Azure API Management subscription key

These are loaded from a `.env` file at the workspace root.

---

## 14. Error Boundary Strategy

### 14.1 Error Boundary Hierarchy

The POC has no error boundaries. Production adds them at three levels:

1. **App-level ErrorBoundary** -- Catches catastrophic errors. Shows a full-page error with "Reload" button.
2. **Content-level ErrorBoundary** -- Around `MainContent` / `Dashboard`. If a component crashes, the sidebar remains functional.
3. **Component-level ErrorBoundary** -- Around `StationCard` in supervisor app. One crashed card does not take down the entire dashboard grid.

### 14.2 ErrorBoundary Component

```typescript
interface ErrorBoundaryProps {
  fallback?: React.ReactNode | ((error: Error, resetError: () => void) => React.ReactNode);
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
  children: React.ReactNode;
}
```

**Features:**
- Logs errors to the backend via `POST /api/report-issue`
- Provides a reset mechanism (remount children)
- Customizable fallback UI per boundary
- Development mode shows full error stack

---

## 15. Loading States Pattern

### 15.1 Design

The POC has a `LoadingOverlay` component but no consistent loading/skeleton pattern. Production adds:

**Global loading overlay** -- For full-page blocking operations (picklist loading, box closing):
```typescript
interface LoadingOverlayProps {
  message?: string;
  isVisible: boolean;
}
```

**Inline loading states** -- For non-blocking operations:
```typescript
interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  message?: string;
}
```

**Skeleton screens** -- For initial data loading in supervisor dashboard:
- `StationCardSkeleton` -- Placeholder while stations load
- `TableSkeleton` -- Placeholder while activity logs load

Loading states are managed locally in each hook that performs async operations. The `setLoading` / `setLoadingMessage` pattern from the POC is preserved but scoped to individual operations rather than a single global flag.

---

## 16. Testing Strategy

### 16.1 Coverage Targets

| Package | Current Coverage | Target Coverage |
|---------|-----------------|-----------------|
| packages/shared | Moderate (3 test files) | 90%+ |
| packages/packer-app | Moderate (4 component + 3 utility tests) | 80%+ |
| packages/supervisor-app | **0% (zero tests)** | 80%+ |

### 16.2 Testing Layers

**Unit Tests (Vitest + React Testing Library):**
- All hooks: `usePackerSession`, `usePicklistManagement`, `useBoxManagement`, `useItemScanning`, `useStationMonitoring`, `useSupervisorSession`, `useSupervisorSettings`, `useStaffingCalculator`, `useUserManagement`
- All utility functions: barcode detection, validation, formatting, logging helpers
- Shared hooks: `useWebSocket`, `useToast`, `useLocalStorage`, `useAuth`
- API client: request/response interceptors, error handling, retry logic

**Component Tests (Vitest + React Testing Library):**
- All modal components: render, user interactions, form validation
- Table components: column visibility, data rendering, sorting
- Sidebar: scan input focus, action buttons, counters
- StationCard: status badge colors, metric display, action buttons
- LoginScreen: user selection, validation, submit
- ToastContainer: toast rendering, dismiss, stacking
- ErrorBoundary: error catching, fallback rendering

**Integration Tests:**
- Barcode scan to picklist load flow
- Item scan to box pack flow
- Box close with API call
- WebSocket message send/receive
- Settings persistence roundtrip

**E2E Tests (Playwright):**
- Packer login flow
- Picklist scan and item packing
- Box close workflow
- Supervisor login and station monitoring
- Supervisor messaging
- Help request workflow

### 16.3 Supervisor App Test Plan (Priority)

Since the supervisor app has zero test coverage, the following tests are prioritized:

1. **useSupervisorSession** -- login, logout, localStorage persistence, user filtering
2. **useStationMonitoring** -- WebSocket event handling, sessions state, help requests
3. **useSupervisorSettings** -- settings load/save, countdown timer
4. **useStaffingCalculator** -- calculation logic, edge cases
5. **useUserManagement** -- CRUD operations, form validation
6. **StationCard** -- rendering, status colors, metrics display
7. **Dashboard** -- grid rendering, session filtering
8. **Sidebar** -- statistics, countdown, action buttons
9. **All modals** -- rendering, form interactions, submit handlers

### 16.4 Test Infrastructure

- **Test runner:** Vitest 4.x with v8 coverage provider
- **DOM environment:** happy-dom (lightweight, faster than jsdom)
- **Component testing:** @testing-library/react + @testing-library/user-event
- **Assertions:** @testing-library/jest-dom matchers
- **Mocking:** Vitest built-in mocking (vi.mock, vi.fn)
- **E2E:** Playwright with Page Object Model pattern
- **CI:** GitHub Actions running unit/integration tests on every PR, E2E on merge to main

### 16.5 Test File Conventions

```
<component>.test.tsx    -- Component tests alongside source
<hook>.test.ts          -- Hook tests alongside source
<utility>.test.ts       -- Utility tests alongside source
__tests__/              -- Integration tests in dedicated directory
e2e/                    -- Playwright E2E tests
  pages/                -- Page Object Models
```

---

## 17. Cross-Domain Dependencies

### 17.1 Backend API Contracts

The frontend consumes:
- REST API endpoints defined by the backend design (auth, users, logs, reports, user-settings, proxy)
- WebSocket events defined by the backend design (station registration, status updates, messaging, help requests)

The frontend must align with the backend's API response shapes. Shared TypeScript types in `packages/shared/src/types/` serve as the contract.

### 17.2 Security Integration

- **JWT token management** -- Frontend obtains tokens from backend `/api/azure-token` endpoint
- **Protected routes** -- While not URL-routed, the app conditionally renders based on auth state
- **WebSocket authentication** -- Production will pass JWT token in Socket.IO `auth` option
- **CORS** -- Backend must allow the frontend's origin
- **Input sanitization** -- Barcode validation and username validation prevent injection

### 17.3 Infrastructure Integration

- **Build output** -- Vite builds are placed in `dist/` directories, served by Nginx in the Docker container
- **Environment variables** -- `VITE_*` variables are injected at build time
- **Health checks** -- Frontend can call `/health` endpoint to verify backend availability
- **Asset optimization** -- Vite handles minification, tree-shaking, and chunk splitting

---

## 18. Migration Notes from POC

### 18.1 File Renames

All `.jsx` files become `.tsx`. All `.js` files become `.ts`. No logic changes required for the rename itself, but all files will need type annotations added.

### 18.2 Breaking Changes from POC

1. **Modal management** -- POC uses 12+ boolean state variables. Production uses centralized `useModalManager`. All modal components receive `isOpen` + `onClose` instead of being conditionally rendered.
2. **Toast system** -- POC supervisor app uses a standalone function. Production uses shared `ToastContext`.
3. **API client** -- POC uses `loggedFetch` wrapper. Production uses `ApiClient` class with interceptors. All API call sites will be updated.
4. **localStorage keys** -- POC uses flat keys. Production uses namespaced keys. A one-time migration function will be provided for users upgrading from POC.
5. **Hooks folder location** -- POC has hooks in `<app>/hooks/` (outside src). Production moves them to `<app>/src/hooks/` for consistency with Vite's source resolution.

### 18.3 Preserved Patterns

The following POC patterns are well-designed and will be preserved:
- Custom hook dependency injection pattern (passing `deps` object)
- `getItemKey()` function for item deduplication
- Barcode detection logic and URL building
- `useLocalStorage` hook API
- Sidebar layout with scan inputs
- Station card design with color-coded metrics
- Activity log with filtering and CSV export
