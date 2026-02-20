/**
 * HelpModal — Lazy-loaded modal for submitting help requests.
 */
import { useState } from 'react';

export default function HelpModal({ onSubmit, onClose }) {
  const [message, setMessage] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit(message.trim());
    setMessage('');
  };

  return (
    <div className="modal-overlay" style={overlayStyle}>
      <div className="modal-content" style={modalStyle}>
        <h3 style={{ marginTop: 0 }}>Request Help</h3>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 12 }}>
            <label htmlFor="helpMessage" style={{ display: 'block', marginBottom: 4 }}>
              Describe what you need help with (optional):
            </label>
            <textarea
              id="helpMessage"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose} style={cancelBtnStyle}>
              Cancel
            </button>
            <button type="submit" style={submitBtnStyle}>
              Send Help Request
            </button>
          </div>
        </form>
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
  width: 400,
  maxWidth: '90vw',
};
const cancelBtnStyle = { padding: '8px 16px', cursor: 'pointer' };
const submitBtnStyle = {
  padding: '8px 16px',
  backgroundColor: '#e53e3e',
  color: 'white',
  border: 'none',
  borderRadius: 4,
  cursor: 'pointer',
};
