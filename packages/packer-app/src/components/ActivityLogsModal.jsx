/**
 * ActivityLogsModal — Lazy-loaded modal for displaying recent activity logs.
 */
import { useState, useEffect } from 'react';
import { loggedFetch, ENDPOINTS, formatDateTime } from '@packing/shared';

export default function ActivityLogsModal({ onClose }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchLogs = async () => {
      try {
        const response = await loggedFetch(ENDPOINTS.LOGS_ACTIVITY + '?limit=50');
        if (response.ok && !cancelled) {
          const data = await response.json();
          setLogs(data.rows || data || []);
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('Failed to load activity logs:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    fetchLogs();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="modal-overlay" style={overlayStyle}>
      <div className="modal-content" style={modalStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0 }}>Activity Logs</h3>
          <button onClick={onClose} style={{ cursor: 'pointer' }}>
            Close
          </button>
        </div>

        {loading ? (
          <p>Loading...</p>
        ) : logs.length === 0 ? (
          <p>No activity logs found.</p>
        ) : (
          <div style={{ maxHeight: 400, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>Time</th>
                  <th style={thStyle}>Action</th>
                  <th style={thStyle}>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log, idx) => (
                  <tr key={log.id || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={tdStyle}>{formatDateTime(log.logged_at || log.timestamp)}</td>
                    <td style={tdStyle}>{log.action}</td>
                    <td style={tdStyle}>
                      {typeof log.data === 'object' ? JSON.stringify(log.data) : log.data || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const overlayStyle = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.5)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  zIndex: 1000,
};
const modalStyle = {
  backgroundColor: 'white',
  padding: 24,
  borderRadius: 8,
  width: 600,
  maxWidth: '90vw',
};
const thStyle = {
  textAlign: 'left',
  padding: '8px 12px',
  borderBottom: '2px solid #cbd5e0',
  fontSize: 13,
};
const tdStyle = { padding: '6px 12px', fontSize: 13 };
