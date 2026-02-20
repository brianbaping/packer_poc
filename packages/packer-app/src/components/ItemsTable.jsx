/**
 * ItemsTable — Displays items remaining on the current picklist.
 */

export default function ItemsTable({ items }) {
  if (!items || items.length === 0) {
    return <p style={{ color: '#718096' }}>No items to pack. Scan a picklist to load items.</p>;
  }

  return (
    <div className="items-table" style={{ overflowX: 'auto' }}>
      <h3>Items to Pack ({items.length})</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={thStyle}>Line</th>
            <th style={thStyle}>Item #</th>
            <th style={thStyle}>Description</th>
            <th style={thStyle}>Serial #</th>
            <th style={thStyle}>Order Qty</th>
            <th style={thStyle}>Packed</th>
            <th style={thStyle}>Remaining</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, idx) => {
            const remaining = (item.orderQuantity || 0) - (item.packedQuantity || 0);
            return (
              <tr key={item.itemKey || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                <td style={tdStyle}>{item.line}</td>
                <td style={tdStyle}>{item.itemNumber}</td>
                <td style={tdStyle}>{item.itemDescription}</td>
                <td style={tdStyle}>{item.serialNumber || '-'}</td>
                <td style={tdStyle}>{item.orderQuantity}</td>
                <td style={tdStyle}>{item.packedQuantity || 0}</td>
                <td style={{ ...tdStyle, fontWeight: remaining > 0 ? 'bold' : 'normal' }}>
                  {remaining}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const thStyle = {
  textAlign: 'left',
  padding: '8px 12px',
  borderBottom: '2px solid #cbd5e0',
  fontSize: 13,
};
const tdStyle = { padding: '6px 12px', fontSize: 13 };
