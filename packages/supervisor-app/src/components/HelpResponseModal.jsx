/**
 * HelpResponseModal — Lazy-loaded modal for supervisor to respond to help requests.
 */
import { useState } from 'react';

export default function HelpResponseModal({ station, onRespond, onClear, onClose }) {
  const [response, setResponse] = useState('');

  const handleRespond = () => {
    if (response.trim()) {
      onRespond(station.username, response.trim());
      setResponse('');
      onClose();
    }
  };

  const handleClear = () => {
    onClear(station.username || station.stationId);
    onClose();
  };

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <h3 style={{ marginTop: 0 }}>Help Request</h3>
        <p>
          <strong>Station:</strong> {station.stationId}
        </p>
        <p>
          <strong>Packer:</strong> {station.displayName || station.username}
        </p>
        {station.helpMessage && (
          <p>
            <strong>Message:</strong> {station.helpMessage}
          </p>
        )}

        <div style={{ marginBottom: 12 }}>
          <label htmlFor="helpResponse" style={{ display: 'block', marginBottom: 4 }}>
            Response:
          </label>
          <textarea
            id="helpResponse"
            value={response}
            onChange={(e) => setResponse(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
          />
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnStyle}>
            Cancel
          </button>
          <button onClick={handleClear} style={{ ...btnStyle, backgroundColor: '#ecc94b' }}>
            Clear Help
          </button>
          <button
            onClick={handleRespond}
            disabled={!response.trim()}
            style={{ ...btnStyle, backgroundColor: '#3182ce', color: 'white' }}
          >
            Send Response
          </button>
        </div>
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
  width: 450,
  maxWidth: '90vw',
};
const btnStyle = {
  padding: '8px 16px',
  cursor: 'pointer',
  borderRadius: 4,
  border: '1px solid #cbd5e0',
};
