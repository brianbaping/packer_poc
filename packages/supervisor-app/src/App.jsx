/**
 * App — Root component for the Supervisor Dashboard.
 *
 * Renders LoginScreen when unauthenticated, Dashboard when authenticated.
 */
import React from 'react';
import { useAuth } from '@packing/shared';
import LoginScreen from './components/LoginScreen.jsx';
import Dashboard from './components/Dashboard.jsx';

export default function App() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <p>Loading...</p>
      </div>
    );
  }

  return isAuthenticated ? <Dashboard /> : <LoginScreen />;
}
