/**
 * PackedBoxesTable — Displays completed/packed boxes.
 */
import React from 'react';
import { formatDateTime } from '@packing/shared';

export default function PackedBoxesTable({ boxes, onViewContents }) {
  if (!boxes || boxes.length === 0) {
    return <p style={{ color: '#718096', fontSize: 13 }}>No packed boxes yet.</p>;
  }

  return (
    <div className="packed-boxes-table" style={{ overflowX: 'auto' }}>
      <h3>Packed Boxes ({boxes.length})</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={thStyle}>Box #</th>
            <th style={thStyle}>Package ID</th>
            <th style={thStyle}>Items</th>
            <th style={thStyle}>Packaging</th>
            <th style={thStyle}>Packed At</th>
            <th style={thStyle}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {boxes.map((box) => (
            <tr key={box.boxId} style={{ borderBottom: '1px solid #e2e8f0' }}>
              <td style={tdStyle}>{box.boxId}</td>
              <td style={tdStyle}>{box.packageId || '-'}</td>
              <td style={tdStyle}>{box.items?.length || 0}</td>
              <td style={tdStyle}>{box.packagingCode || box.cardboardId || '-'}</td>
              <td style={tdStyle}>{formatDateTime(box.packedAt)}</td>
              <td style={tdStyle}>
                {onViewContents && (
                  <button
                    onClick={() => onViewContents(box)}
                    style={{ padding: '2px 8px', fontSize: 12, cursor: 'pointer' }}
                  >
                    View
                  </button>
                )}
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
