/**
 * useStationMonitoring — Subscribes to all-stations WebSocket events
 * and maintains the station list.
 */
import { useState, useEffect, useCallback } from 'react';
import { useWebSocket, ALL_STATIONS, GET_ALL_STATIONS } from '@packing/shared';

export function useStationMonitoring() {
  const { on, emit, connected } = useWebSocket();
  const [stations, setStations] = useState([]);

  // Subscribe to all-stations broadcasts
  useEffect(() => {
    const cleanup = on(ALL_STATIONS, (stationData) => {
      setStations(Array.isArray(stationData) ? stationData : []);
    });
    return cleanup;
  }, [on]);

  // Request initial station list on connect
  useEffect(() => {
    if (connected) {
      emit(GET_ALL_STATIONS);
    }
  }, [connected, emit]);

  const refreshStations = useCallback(() => {
    if (connected) {
      emit(GET_ALL_STATIONS);
    }
  }, [connected, emit]);

  return {
    stations,
    refreshStations,
  };
}
