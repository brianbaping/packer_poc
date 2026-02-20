/**
 * Supervisor Dashboard Application — Entry point
 *
 * Sets up the provider tree: ErrorBoundary -> AuthProvider -> WebSocketProvider -> App
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider, WebSocketProvider, ErrorBoundary } from '@packing/shared';
import App from './App.jsx';

const wsUrl = window.location.origin;

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <WebSocketProvider url={wsUrl}>
          <App />
        </WebSocketProvider>
      </AuthProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
