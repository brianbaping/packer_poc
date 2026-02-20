/**
 * CurrentBoxTable — Displays items in the current (open) box.
 */
import React from 'react';

export default function CurrentBoxTable({ items, onRemoveItem }) {
  if (!items || items.length === 0) {
    return <p style={{ color: '#718096', fontSize: 13 }}>Current box is empty. Scan items to add.</p>;
  }

  return (
    <div className="current-box-table" style={{ overflowX: 'auto' }}>
      <h3>Current Box ({items.length} items)</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={thStyle}>Line</th>
            <th style={thStyle}>Item #</th>
            <th style={thStyle}>Serial #</th>
            <th style={thStyle}>Qty</th>
            <th style={thStyle}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, idx) => (
            <tr key={item.itemKey || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
              <td style={tdStyle}>{item.line}</td>
              <td style={tdStyle}>{item.itemNumber}</td>
              <td style={tdStyle}>{item.serialNumber || '-'}</td>
              <td style={tdStyle}>{item.packedQuantity || 1}</td>
              <td style={tdStyle}>
                <button
                  onClick={() => onRemoveItem(idx)}
                  style={{ padding: '2px 8px', fontSize: 12, cursor: 'pointer' }}
                  title="Remove item from box"
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const thStyle = { textAlign: 'left', padding: '8px 12px', borderBottom: '2px solid #cbd5e0', fontSize: 13 };
const tdStyle = { padding: '6px 12px', fontSize: 13 };
