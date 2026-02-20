/**
 * App — Root component for the Packer Station Application.
 *
 * Renders LoginScreen when unauthenticated, PackerDashboard when authenticated.
 */
import React from 'react';
import { useAuth } from '@packing/shared';
import LoginScreen from './components/LoginScreen.jsx';
import PackerDashboard from './components/PackerDashboard.jsx';

export default function App() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <p>Loading...</p>
      </div>
    );
  }

  return isAuthenticated ? <PackerDashboard /> : <LoginScreen />;
}
