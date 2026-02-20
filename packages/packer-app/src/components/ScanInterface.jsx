/**
 * ScanInterface — Barcode scanning input and status display.
 */
import { useRef, useEffect } from 'react';

export default function ScanInterface({
  scanValue,
  onScanChange,
  onScanSubmit,
  detectedType,
  disabled,
  placeholder = 'Scan barcode...',
  label = 'Scan',
}) {
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (scanValue.trim()) {
      onScanSubmit(scanValue.trim());
    }
  };

  return (
    <div className="scan-interface" style={{ marginBottom: 16 }}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8 }}>
        <input
          ref={inputRef}
          type="text"
          value={scanValue}
          onChange={(e) => onScanChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus
          style={{ flex: 1, padding: 8 }}
        />
        <button
          type="submit"
          disabled={disabled || !scanValue.trim()}
          style={{ padding: '8px 16px' }}
        >
          {label}
        </button>
      </form>
      {detectedType && detectedType.type && (
        <div
          style={{
            marginTop: 4,
            fontSize: 12,
            color:
              detectedType.status === 'error'
                ? '#c53030'
                : detectedType.status === 'success'
                  ? '#2f855a'
                  : '#975a16',
          }}
        >
          {detectedType.type}
        </div>
      )}
    </div>
  );
}
