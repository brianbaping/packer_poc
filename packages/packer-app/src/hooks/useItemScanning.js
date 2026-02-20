/**
 * useItemScanning — Barcode parse, validate against picklist, trigger packing.
 */
import { useState, useCallback } from 'react';

export function useItemScanning({
  items,
  setItems,
  addItemToBox,
  setSessionItemsPacked,
  getItemKey,
  toast,
}) {
  const [scanInput, setScanInput] = useState('');
  const [detectedType, setDetectedType] = useState({ type: '', status: '' });

  const handleItemScan = useCallback(
    (scannedValue) => {
      if (!scannedValue.trim()) {
        return;
      }

      // Find matching item by UPC, serial, or item number
      const item = items.find(
        (i) =>
          i.upcNumber === scannedValue ||
          i.serialNumber === scannedValue ||
          i.itemNumber === scannedValue
      );

      if (!item) {
        setDetectedType({ type: 'Item Not Found', status: 'error' });
        toast?.error(`Item "${scannedValue}" not found in picklist`);
        setScanInput('');
        return;
      }

      const remaining = (item.orderQuantity || 0) - (item.packedQuantity || 0);
      if (remaining <= 0) {
        setDetectedType({ type: 'Already Packed', status: 'error' });
        toast?.warning('Item is already fully packed');
        setScanInput('');
        return;
      }

      // Pack one unit
      const quantityToPack = 1;
      const itemKey = getItemKey ? getItemKey(item) : item.itemKey || item.line;

      addItemToBox({ ...item, packedQuantity: quantityToPack }, getItemKey);
      setSessionItemsPacked((prev) => prev + quantityToPack);

      // Update items list
      const newPacked = (item.packedQuantity || 0) + quantityToPack;
      if (newPacked >= item.orderQuantity) {
        setItems(
          items.filter((i) => (getItemKey ? getItemKey(i) : i.itemKey || i.line) !== itemKey)
        );
      } else {
        setItems(
          items.map((i) =>
            (getItemKey ? getItemKey(i) : i.itemKey || i.line) === itemKey
              ? { ...i, packedQuantity: newPacked }
              : i
          )
        );
      }

      setDetectedType({ type: 'Item Added', status: 'success' });
      setScanInput('');
    },
    [items, setItems, addItemToBox, setSessionItemsPacked, getItemKey, toast]
  );

  return {
    scanInput,
    setScanInput,
    detectedType,
    handleItemScan,
  };
}
