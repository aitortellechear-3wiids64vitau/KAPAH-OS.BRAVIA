import { useCallback, useEffect, useRef, useState } from 'react';
import type { KapahSnapshot } from '../types/kapah';

export type WsStatus = 'connected' | 'reconnecting' | 'disconnected';

export function useKapahStore() {
  const [snapshot, setSnapshot] = useState<KapahSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsStatus>('disconnected');
  const [lastRoutineAlert, setLastRoutineAlert] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/snapshot');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as KapahSnapshot;
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error conectando con KAPAH Core');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();

    let disposed = false;

    const connectWs = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsStatus('connected');
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            payload?: { routineName?: string; tomorrowSummary?: string; connectedClients?: number };
          };
          if (msg.type === 'state:changed') {
            void fetchSnapshot();
          } else if (msg.type === 'routine:executed' && msg.payload?.routineName) {
            const summary = msg.payload.tomorrowSummary
              ? ` — ${msg.payload.tomorrowSummary}`
              : '';
            setLastRoutineAlert(`Rutina "${msg.payload.routineName}" ejecutada${summary}`);
            void fetchSnapshot();
          } else if (msg.type === 'clients:count' && msg.payload?.connectedClients !== undefined) {
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    stats: {
                      ...prev.stats,
                      connectedClients: msg.payload!.connectedClients!,
                    },
                  }
                : prev
            );
          }
        } catch {
          // Ignore invalid socket frames
        }
      };

      socket.onclose = () => {
        if (disposed) return;
        setWsStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connectWs, 2500);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [fetchSnapshot]);

  return {
    snapshot,
    loading,
    error,
    wsStatus,
    lastRoutineAlert,
    clearRoutineAlert: () => setLastRoutineAlert(null),
    refresh: fetchSnapshot,
  };
}
