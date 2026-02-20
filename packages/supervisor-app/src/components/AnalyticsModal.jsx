/**
 * AnalyticsModal — Lazy-loaded modal with Recharts for daily/range summaries.
 */
import { useState, useEffect } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { loggedFetch, ENDPOINTS } from '@packing/shared';

export default function AnalyticsModal({ onClose }) {
  const [dateRange, setDateRange] = useState({
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
  });
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchReport = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      const response = await loggedFetch(`${ENDPOINTS.REPORTS_DATE_RANGE}?${params}`);
      if (response.ok) {
        const result = await response.json();
        setData(Array.isArray(result) ? result : []);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Failed to fetch analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0 }}>Analytics</h3>
          <button onClick={onClose} style={{ cursor: 'pointer' }}>
            Close
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'flex-end' }}>
          <div>
            <label style={{ display: 'block', fontSize: 12 }}>Start Date</label>
            <input
              type="date"
              value={dateRange.startDate}
              onChange={(e) => setDateRange((p) => ({ ...p, startDate: e.target.value }))}
              style={{ padding: 4 }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12 }}>End Date</label>
            <input
              type="date"
              value={dateRange.endDate}
              onChange={(e) => setDateRange((p) => ({ ...p, endDate: e.target.value }))}
              style={{ padding: 4 }}
            />
          </div>
          <button onClick={fetchReport} disabled={loading} style={{ padding: '4px 12px' }}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>

        {data.length > 0 ? (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="packerName" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="totalItemsPacked" fill="#3182ce" name="Items Packed" />
              <Bar dataKey="totalBoxesPacked" fill="#38a169" name="Boxes Packed" />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p style={{ color: '#718096', textAlign: 'center' }}>
            {loading ? 'Loading data...' : 'No data available for the selected date range.'}
          </p>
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
  width: 700,
  maxWidth: '90vw',
};
