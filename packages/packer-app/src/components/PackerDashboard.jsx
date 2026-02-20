/**
 * PackerDashboard — Main working view for packer stations.
 *
 * Combines scan interface, items table, current box, packed boxes,
 * and lazy-loaded modals.
 */
import { lazy, Suspense, useState } from 'react';
import { usePackerSession } from '../hooks/usePackerSession.js';
import { usePicklistManagement } from '../hooks/usePicklistManagement.js';
import { useBoxManagement } from '../hooks/useBoxManagement.js';
import { useItemScanning } from '../hooks/useItemScanning.js';
import ScanInterface from './ScanInterface.jsx';
import ItemsTable from './ItemsTable.jsx';
import CurrentBoxTable from './CurrentBoxTable.jsx';
import PackedBoxesTable from './PackedBoxesTable.jsx';

const HelpModal = lazy(() => import('./HelpModal.jsx'));
const ActivityLogsModal = lazy(() => import('./ActivityLogsModal.jsx'));

export default function PackerDashboard() {
  const session = usePackerSession();
  const picklist = usePicklistManagement({ toast: session.toast });
  const box = useBoxManagement();

  const scanning = useItemScanning({
    items: picklist.items,
    setItems: picklist.setItems,
    addItemToBox: box.addItem,
    setSessionItemsPacked: session.setSessionItemsPacked,
    getItemKey: picklist.getItemKey,
    toast: session.toast,
  });

  // Picklist scan state
  const [picklistScan, setPicklistScan] = useState('');

  // Modal visibility
  const [showHelp, setShowHelp] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  const handlePicklistScan = (value) => {
    picklist.loadPicklist(value);
    setPicklistScan('');
  };

  const handleCloseBox = () => {
    if (box.currentBox.length === 0) {
      session.toast.warning('No items in current box');
      return;
    }
    box.closeBox({
      packageId: '',
      packagingCode: '',
      username: session.user?.username,
    });
    session.setSessionBoxesPacked((prev) => prev + 1);
    session.toast.success('Box closed successfully');
  };

  const handleHelpSubmit = (message) => {
    session.requestHelp(message);
    setShowHelp(false);
  };

  return (
    <div className="packer-dashboard" style={{ padding: 16 }}>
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
          <h1 style={{ margin: 0, fontSize: 20 }}>Packer Station</h1>
          <span style={{ fontSize: 13, color: '#718096' }}>
            {session.user?.username} | Station: {session.stationId || 'Not set'} |{' '}
            <span style={{ color: session.connected ? '#38a169' : '#e53e3e' }}>
              {session.connected ? 'Connected' : 'Disconnected'}
            </span>
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setShowHelp(true)} style={btnStyle}>
            Help
          </button>
          <button onClick={() => setShowLogs(true)} style={btnStyle}>
            Logs
          </button>
          <button
            onClick={() => session.toggleMaintenance(!session.isMaintenance)}
            style={{ ...btnStyle, backgroundColor: session.isMaintenance ? '#ecc94b' : undefined }}
          >
            {session.isMaintenance ? 'End Maintenance' : 'Maintenance'}
          </button>
          <button
            onClick={session.logout}
            style={{ ...btnStyle, backgroundColor: '#e53e3e', color: 'white' }}
          >
            Logout
          </button>
        </div>
      </header>

      {/* Station ID setup */}
      {!session.stationId && (
        <div
          style={{
            marginBottom: 16,
            padding: 16,
            border: '1px solid #bee3f8',
            borderRadius: 8,
            backgroundColor: '#ebf8ff',
          }}
        >
          <p style={{ margin: '0 0 8px 0' }}>Enter your station ID to begin:</p>
          <input
            type="text"
            placeholder="Scan or type station ID..."
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.target.value.trim()) {
                session.setStationId(e.target.value.trim());
              }
            }}
            style={{ padding: 8, width: 300 }}
          />
        </div>
      )}

      {session.stationId && (
        <>
          {/* Picklist Scanner */}
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ margin: '0 0 8px 0' }}>Load Picklist</h3>
            <ScanInterface
              scanValue={picklistScan}
              onScanChange={setPicklistScan}
              onScanSubmit={handlePicklistScan}
              detectedType={picklist.detectedType}
              disabled={picklist.loading}
              placeholder="Scan picklist, tote, or package ID..."
              label="Load"
            />
          </div>

          {/* Picklist Info */}
          {picklist.currentPicklist && (
            <div
              style={{
                marginBottom: 16,
                padding: 8,
                backgroundColor: '#f7fafc',
                borderRadius: 4,
                fontSize: 13,
              }}
            >
              <strong>Picklist:</strong> {picklist.currentPicklist} | <strong>Customer:</strong>{' '}
              {picklist.companyName || '-'} | <strong>Ship Via:</strong>{' '}
              {picklist.shippingMethod || '-'} | <strong>Delivery:</strong>{' '}
              {picklist.deliveryNumber || '-'}
              <button
                onClick={picklist.clearPicklist}
                style={{ marginLeft: 12, fontSize: 12, cursor: 'pointer' }}
              >
                Clear
              </button>
            </div>
          )}

          {/* Item Scanner */}
          {picklist.items.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h3 style={{ margin: '0 0 8px 0' }}>Scan Item</h3>
              <ScanInterface
                scanValue={scanning.scanInput}
                onScanChange={scanning.setScanInput}
                onScanSubmit={scanning.handleItemScan}
                detectedType={scanning.detectedType}
                placeholder="Scan item barcode..."
                label="Pack"
              />
            </div>
          )}

          {/* Items Table */}
          <ItemsTable items={picklist.items} />

          {/* Current Box */}
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Current Box</h3>
              <button
                onClick={handleCloseBox}
                disabled={box.currentBox.length === 0}
                style={btnStyle}
              >
                Close Box
              </button>
            </div>
            <CurrentBoxTable items={box.currentBox} onRemoveItem={box.removeItem} />
          </div>

          {/* Packed Boxes */}
          <div style={{ marginTop: 16 }}>
            <PackedBoxesTable boxes={box.packedBoxes} />
          </div>

          {/* Session Stats */}
          <div
            style={{
              marginTop: 16,
              padding: 8,
              backgroundColor: '#f7fafc',
              borderRadius: 4,
              fontSize: 13,
            }}
          >
            <strong>Session:</strong> Items: {session.sessionItemsPacked} | Boxes:{' '}
            {session.sessionBoxesPacked}
          </div>
        </>
      )}

      {/* Messages */}
      {session.messages.length > 0 && (
        <div style={{ position: 'fixed', bottom: 16, right: 16, maxWidth: 400 }}>
          {session.messages.map((msg, idx) => (
            <div
              key={idx}
              style={{
                padding: 12,
                marginBottom: 8,
                backgroundColor: '#ebf8ff',
                border: '1px solid #bee3f8',
                borderRadius: 8,
              }}
            >
              <div style={{ fontWeight: 'bold', marginBottom: 4 }}>{msg.from || 'Supervisor'}</div>
              <div>{msg.message}</div>
              <button
                onClick={() => session.acknowledgeMessage(idx)}
                style={{ marginTop: 4, fontSize: 12, cursor: 'pointer' }}
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Lazy-loaded modals */}
      <Suspense fallback={null}>
        {showHelp && <HelpModal onSubmit={handleHelpSubmit} onClose={() => setShowHelp(false)} />}
        {showLogs && <ActivityLogsModal onClose={() => setShowLogs(false)} />}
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
