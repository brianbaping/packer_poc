/**
 * StationCard — Memoized card displaying packer station info.
 *
 * Wrapped in React.memo to prevent re-renders when unrelated stations update.
 */
import React from 'react';
import { formatDateTime, formatStatus } from '@packing/shared';

function StationCardInner({ station, onHelpClick, onSendMessage, rateTarget }) {
  const getItemsPerMinColor = (rate) => {
    const r = parseFloat(rate) || 0;
    const target = parseFloat(rateTarget) || 1.0;
    if (r < target * 0.9) {
      return '#ffcdd2';
    }
    if (r >= target * 0.9 && r <= target * 1.1) {
      return '#bbdefb';
    }
    return '#c8e6c9';
  };

  const displayName = station.displayName || station.username;
  const isOnline = station.status !== 'offline';

  return (
    <div
      className={`station-card ${station.status || ''}`}
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        padding: 16,
        backgroundColor: station.needsHelp ? '#fff5f5' : '#fff',
        opacity: isOnline ? 1 : 0.6,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: 16 }}>{displayName}</h3>
          {station.stationId && (
            <span style={{ fontSize: 12, color: '#718096' }}>{station.stationId}</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 12,
              fontSize: 11,
              fontWeight: 'bold',
              backgroundColor: station.needsHelp ? '#fed7d7' : '#edf2f7',
              color: station.needsHelp ? '#c53030' : '#4a5568',
              cursor: station.needsHelp ? 'pointer' : 'default',
            }}
            onClick={() => station.needsHelp && onHelpClick?.(station)}
          >
            {station.needsHelp ? 'NEEDS HELP' : formatStatus(station.status)}
          </span>
          {isOnline && onSendMessage && (
            <button
              onClick={() => onSendMessage(station.username, displayName)}
              title="Send message"
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16 }}
            >
              Send
            </button>
          )}
        </div>
      </div>

      {/* Login time */}
      {station.lastUpdate && isOnline && (
        <div style={{ fontSize: 12, color: '#718096', marginBottom: 8 }}>
          Last update: {formatDateTime(station.lastUpdate)}
        </div>
      )}

      {/* Metrics */}
      <div style={{ display: 'flex', gap: 16 }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 'bold' }}>{station.itemsPacked || 0}</div>
          <div style={{ fontSize: 11, color: '#718096' }}>Items</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 'bold' }}>{station.boxesPacked || 0}</div>
          <div style={{ fontSize: 11, color: '#718096' }}>Boxes</div>
        </div>
        <div
          style={{
            textAlign: 'center',
            backgroundColor:
              isOnline && station.itemsPerMinute !== null && station.itemsPerMinute !== undefined
                ? getItemsPerMinColor(station.itemsPerMinute)
                : 'transparent',
            borderRadius: 8,
            padding: '4px 8px',
          }}
        >
          <div style={{ fontSize: 20, fontWeight: 'bold' }}>
            {station.itemsPerMinute !== null && station.itemsPerMinute !== undefined
              ? Number(station.itemsPerMinute).toFixed(2)
              : '0.00'}
          </div>
          <div style={{ fontSize: 11, color: '#718096' }}>Items/Min</div>
        </div>
      </div>
    </div>
  );
}

const StationCard = React.memo(StationCardInner);
export default StationCard;
