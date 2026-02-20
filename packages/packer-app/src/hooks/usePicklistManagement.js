/**
 * usePicklistManagement — Loads and tracks picklist from MES API proxy.
 */
import { useState, useCallback } from 'react';
import { loggedFetch, useLocalStorage } from '@packing/shared';
import { detectBarcodeType, buildApiUrl, getHttpMethodForIdType } from '../utils/barcode.js';

export function usePicklistManagement({ toast }) {
  const [items, setItems] = useLocalStorage('packingItems', []);
  const [currentPicklist, setCurrentPicklist] = useLocalStorage('currentPicklist', '');
  const [companyName, setCompanyName] = useLocalStorage('companyName', '');
  const [shippingMethod, setShippingMethod] = useLocalStorage('shippingMethod', '');
  const [deliveryNumber, setDeliveryNumber] = useLocalStorage('deliveryNumber', '');
  const [shipDate, setShipDate] = useLocalStorage('shipDate', '');
  const [customerNumber, setCustomerNumber] = useLocalStorage('customerNumber', '');
  const [detectedType, setDetectedType] = useState({ type: '', status: '' });
  const [loading, setLoading] = useState(false);

  const getItemKey = useCallback((item) => {
    if (item.serialNumber) {
      return `${item.line}|${item.serialNumber}`;
    }
    return item.line;
  }, []);

  const loadPicklist = useCallback(
    async (scannedValue) => {
      const detection = detectBarcodeType(scannedValue);
      if (detection.status === 'error') {
        setDetectedType(detection);
        toast?.error(detection.type);
        return false;
      }

      setDetectedType(detection);
      setLoading(true);

      try {
        const url = buildApiUrl(scannedValue, detection.idType);
        const method = getHttpMethodForIdType(detection.idType);

        const response = await loggedFetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
        });

        if (response.ok) {
          const data = await response.json();

          const deliveryAddress = (data.addresses || []).find((a) => a.addressType === 'DELIVERY');

          let formattedShipDate = '';
          if (data.shipDate) {
            const d = new Date(data.shipDate);
            formattedShipDate = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;
          }

          const mappedItems = (data.packingSlip || [])
            .map((item) => {
              const mapped = {
                line: `${item.orderLineNumber}-${item.scheduleNumber}-${item.orderLineSuffix}`,
                orderNumber: item.orderNumber,
                serialNumber: item.serialNumber || '',
                upcNumber: item.upcNumber || '',
                itemNumber: item.productNumber,
                itemDescription: item.itemDescription,
                orderQuantity: item.orderedQuantity,
                packedQuantity: 0,
                location: item.location || '',
                estimatedWeight: item.estimatedItemWeight || 0,
                isPacked: false,
              };
              mapped.itemKey = getItemKey(mapped);
              return mapped;
            })
            .sort((a, b) => {
              const aLine = parseInt(a.line?.split('-')[0] || '0');
              const bLine = parseInt(b.line?.split('-')[0] || '0');
              return aLine - bLine;
            });

          setItems(mappedItems);
          setCurrentPicklist(scannedValue);
          setCompanyName(deliveryAddress?.customerName || '');
          setCustomerNumber(data.customerNumber || '');
          setShippingMethod(data.shipVia || '');
          setDeliveryNumber(data.deliveryNumber || '');
          setShipDate(formattedShipDate);
          setDetectedType({ type: `${detection.idType} Loaded`, status: 'success' });

          return true;
        } else {
          toast?.error(`Failed to load picklist (${response.status})`);
          setDetectedType({ type: 'Error', status: 'error' });
          return false;
        }
      } catch (err) {
        toast?.error(`Error: ${err.message}`);
        setDetectedType({ type: 'Network Error', status: 'error' });
        return false;
      } finally {
        setLoading(false);
      }
    },
    [
      toast,
      getItemKey,
      setItems,
      setCurrentPicklist,
      setCompanyName,
      setCustomerNumber,
      setShippingMethod,
      setDeliveryNumber,
      setShipDate,
    ]
  );

  const clearPicklist = useCallback(() => {
    setItems([]);
    setCurrentPicklist('');
    setCompanyName('');
    setShippingMethod('');
    setDeliveryNumber('');
    setShipDate('');
    setCustomerNumber('');
    setDetectedType({ type: '', status: '' });
  }, [
    setItems,
    setCurrentPicklist,
    setCompanyName,
    setShippingMethod,
    setDeliveryNumber,
    setShipDate,
    setCustomerNumber,
  ]);

  return {
    items,
    setItems,
    currentPicklist,
    companyName,
    shippingMethod,
    deliveryNumber,
    shipDate,
    customerNumber,
    detectedType,
    loading,
    loadPicklist,
    clearPicklist,
    getItemKey,
  };
}
