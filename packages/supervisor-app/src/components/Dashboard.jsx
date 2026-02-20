/**
 * Dashboard — Main supervisor view: station grid, help banner, metrics.
 *
 * Uses React.lazy for all modals.
 */
import { lazy, Suspense, useState } from 'react';
import { useSupervisorSession } from '../hooks/useSupervisorSession.js';
import { useStationMonitoring } from '../hooks/useStationMonitoring.js';
import { useUserManagement } from '../hooks/useUserManagement.js';
import { useStaffingCalculator } from '../hooks/useStaffingCalculator.js';
import StationCard from './StationCard.jsx';
import StaffingCalculator from './StaffingCalculator.jsx';

const HelpResponseModal = lazy(() => import('./HelpResponseModal.jsx'));
const MessageModal = lazy(() => import('./MessageModal.jsx'));
const UserManagementModal = lazy(() => import('./UserManagementModal.jsx'));
const AnalyticsModal = lazy(() => import('./AnalyticsModal.jsx'));

export default function Dashboard() {
  const session = useSupervisorSession();
  const monitoring = useStationMonitoring();
  const staffing = useStaffingCalculator({ stations: monitoring.stations, toast: session.toast });

  // Modal state
  const [helpStation, setHelpStation] = useState(null);
  const [messageTarget, setMessageTarget] = useState(null);
  const [showUsers, setShowUsers] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);

  // User management
  const userMgmt = useUserManagement({ isOpen: showUsers, toast: session.toast });

  // Rate target for color coding
  const [rateTarget] = useState(1.0);

  const handleHelpClick = (station) => setHelpStation(station);
  const handleSendMessage = (username, displayName) => setMessageTarget({ username, displayName });

  const helpStations = monitoring.stations.filter((s) => s.needsHelp);

  return (
    <div className="supervisor-dashboard" style={{ padding: 16 }}>
      {/* Header */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
          paddingBottom: 8,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 20 }}>Supervisor Dashboard</h1>
          <span style={{ fontSize: 13, color: '#718096' }}>
            {session.user?.username} |{' '}
            <span style={{ color: session.connected ? '#38a169' : '#e53e3e' }}>
              {session.connected ? 'Connected' : 'Disconnected'}
            </span>
            {' | '}
            {monitoring.stations.length} stations
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setShowAnalytics(true)} style={btnStyle}>
            Analytics
          </button>
          <button onClick={() => setShowUsers(true)} style={btnStyle}>
            Users
          </button>
          <button onClick={monitoring.refreshStations} style={btnStyle}>
            Refresh
          </button>
          <button
            onClick={session.logout}
            style={{ ...btnStyle, backgroundColor: '#e53e3e', color: 'white' }}
          >
            Logout
          </button>
        </div>
      </header>

      {/* Help Banner */}
      {helpStations.length > 0 && (
        <div
          style={{
            padding: 12,
            marginBottom: 16,
            backgroundColor: '#fff5f5',
            border: '1px solid #fed7d7',
            borderRadius: 8,
          }}
        >
          <strong style={{ color: '#c53030' }}>Help Needed:</strong>{' '}
          {helpStations.map((s) => s.displayName || s.username).join(', ')}
        </div>
      )}

      {/* Station Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: 16,
          marginBottom: 24,
        }}
      >
        {monitoring.stations.map((station) => (
          <StationCard
            key={station.stationId || station.username}
            station={station}
            onHelpClick={handleHelpClick}
            onSendMessage={handleSendMessage}
            rateTarget={rateTarget}
          />
        ))}
        {monitoring.stations.length === 0 && (
          <p style={{ color: '#718096', gridColumn: '1 / -1', textAlign: 'center' }}>
            No active stations. Waiting for packers to connect...
          </p>
        )}
      </div>

      {/* Staffing Calculator */}
      <StaffingCalculator
        dailyItems={staffing.dailyItems}
        setDailyItems={staffing.setDailyItems}
        workHours={staffing.workHours}
        setWorkHours={staffing.setWorkHours}
        defaultRate={staffing.defaultRate}
        setDefaultRate={staffing.setDefaultRate}
        staffingResults={staffing.staffingResults}
        onCalculate={staffing.calculateStaffing}
        onSaveRate={staffing.saveCurrentAverageRate}
      />

      {/* Lazy-loaded Modals */}
      <Suspense fallback={null}>
        {helpStation && (
          <HelpResponseModal
            station={helpStation}
            onRespond={session.sendMessage}
            onClear={session.clearHelp}
            onClose={() => setHelpStation(null)}
          />
        )}
        {messageTarget && (
          <MessageModal
            targetUsername={messageTarget.username}
            targetDisplayName={messageTarget.displayName}
            onSend={session.sendMessage}
            onClose={() => setMessageTarget(null)}
          />
        )}
        {showUsers && (
          <UserManagementModal
            users={userMgmt.users}
            onCreateUser={userMgmt.createUser}
            onDeleteUser={userMgmt.deleteUser}
            onClose={() => setShowUsers(false)}
          />
        )}
        {showAnalytics && <AnalyticsModal onClose={() => setShowAnalytics(false)} />}
      </Suspense>
    </div>
  );
}

const btnStyle = {
  padding: '6px 12px',
  cursor: 'pointer',
  borderRadius: 4,
  border: '1px solid #cbd5e0',
};
