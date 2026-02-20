/**
 * MessageModal — Lazy-loaded modal for sending message to a packer.
 */
import { useState } from 'react';

export default function MessageModal({ targetUsername, targetDisplayName, onSend, onClose }) {
  const [message, setMessage] = useState('');

  const handleSend = () => {
    if (message.trim()) {
      onSend(targetUsername, message.trim());
      setMessage('');
      onClose();
    }
  };

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <h3 style={{ marginTop: 0 }}>Send Message to {targetDisplayName || targetUsername}</h3>

        <div style={{ marginBottom: 12 }}>
          <label htmlFor="packerMessage" style={{ display: 'block', marginBottom: 4 }}>
            Message:
          </label>
          <textarea
            id="packerMessage"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
            autoFocus
          />
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnStyle}>
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={!message.trim()}
            style={{ ...btnStyle, backgroundColor: '#3182ce', color: 'white' }}
          >
            Send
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
  width: 400,
  maxWidth: '90vw',
};
const btnStyle = {
  padding: '8px 16px',
  cursor: 'pointer',
  borderRadius: 4,
  border: '1px solid #cbd5e0',
};
