/**
 * useStaffingCalculator — Staffing math calculations.
 */
import { useState, useCallback } from 'react';
import { useLocalStorage } from '@packing/shared';

export function useStaffingCalculator({ stations, toast }) {
  const [dailyItems, setDailyItems] = useState('');
  const [workHours, setWorkHours] = useState('8');
  const [defaultRate, setDefaultRate] = useLocalStorage('defaultPackerRate', '1.0');
  const [staffingResults, setStaffingResults] = useState(null);

  const saveCurrentAverageRate = useCallback(() => {
    const activePackers = stations.filter(
      (s) => s.status === 'active' && s.itemsPerMinute > 0,
    );

    if (activePackers.length === 0) {
      toast?.error('No active packers with valid rates found.');
      return;
    }

    const totalRate = activePackers.reduce((sum, s) => sum + (s.itemsPerMinute || 0), 0);
    const avg = (totalRate / activePackers.length).toFixed(2);
    setDefaultRate(avg);
    toast?.success(`Average rate saved: ${avg} items/min (${activePackers.length} packers)`);
  }, [stations, toast, setDefaultRate]);

  const calculateStaffing = useCallback(() => {
    const items = parseInt(dailyItems);
    const hours = parseFloat(workHours);
    const rate = parseFloat(defaultRate);

    if (!items || !hours || items <= 0 || hours <= 0) {
      return;
    }

    if (!rate || rate <= 0) {
      setStaffingResults({ error: 'Please enter a valid default rate', packers: [] });
      return;
    }

    const workMinutes = hours * 60;
    const activePackers = stations
      .filter((s) => s.status === 'active' || s.status === 'online')
      .map((s) => ({
        username: s.username,
        displayName: s.displayName,
        itemsPerMin: s.itemsPerMinute > 0 ? s.itemsPerMinute : rate,
        itemsPerDay: (s.itemsPerMinute > 0 ? s.itemsPerMinute : rate) * workMinutes,
      }))
      .sort((a, b) => b.itemsPerMin - a.itemsPerMin);

    if (activePackers.length === 0) {
      setStaffingResults({ error: 'No active packers found.', packers: [] });
      return;
    }

    const totalCapacity = activePackers.reduce((sum, p) => sum + p.itemsPerDay, 0);
    const avgItemsPerMin = totalCapacity / workMinutes;
    const shortfall = items - totalCapacity;

    setStaffingResults({
      totalPackers: activePackers.length,
      requiredPackers: activePackers,
      totalCapacity,
      avgItemsPerMin,
      remainingItems: Math.max(0, shortfall),
      shortfall,
      canComplete: shortfall <= 0,
    });
  }, [dailyItems, workHours, defaultRate, stations]);

  return {
    dailyItems,
    setDailyItems,
    workHours,
    setWorkHours,
    defaultRate,
    setDefaultRate,
    staffingResults,
    saveCurrentAverageRate,
    calculateStaffing,
  };
}
