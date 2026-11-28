import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { connectSocket } from '../services/socket';

const RealtimeContext = createContext(null);

const SAMPLE_MS = 20;        // 50 Hz
const HISTORY_MS = 10000;    // giữ 10 giây gần nhất cho biểu đồ 3 trục
const METRICS_MS = 60000;    // giữ 60 giây gần nhất cho biểu đồ Đỉnh gia tốc & AI

/**
 * Giữ kết nối Socket.IO và trạng thái realtime của đai BELT-000001
 */
export function RealtimeProvider({ children }) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [live, setLive] = useState({});
  const [sensor, setSensor] = useState({});
  const [discovered, setDiscovered] = useState([]);
  const liveRef = useRef({});

  useEffect(() => {
    const s = connectSocket();
    setSocket(s);

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', () => {
      setConnected(false);
      if (!s.active) s.connect();
    });

    s.on('device:update', (update) => {
      const before = liveRef.current[update.code];
      liveRef.current = { ...liveRef.current, [update.code]: update };
      setLive(liveRef.current);

      if (update.state === 'FALL_DETECTED' && (!before || before.state !== 'FALL_DETECTED')) {
        const who = update.workerName || update.code;
        toast(`${who}: nghi ngã. Đai đang kêu, chờ công nhân tự hủy.`, { id: `fall-${update.code}`, duration: 20000 });
      } else if (update.state !== 'FALL_DETECTED' && before && before.state === 'FALL_DETECTED') {
        toast.dismiss(`fall-${update.code}`);
        if (update.state === 'NORMAL') toast.success(`${update.workerName || update.code} đã tự hủy báo ngã.`);
      }
    });

    s.on('device:sensor:init', (snapshots) => {
      if (!snapshots || typeof snapshots !== 'object') return;
      setSensor((prev) => ({ ...snapshots, ...prev }));
    });

    s.on('device:sensor', ({ code, samples, label, probability }) => {
      const valid = (samples || []).filter((x) => Array.isArray(x) && x.length === 6 && x.every(Number.isFinite));
      if (valid.length === 0) return;
      let peakG = 0;
      for (const [ax, ay, az] of valid) {
        const svm = Math.sqrt(ax * ax + ay * ay + az * az);
        if (svm > peakG) peakG = svm;
      }
      const now = Date.now();
      setSensor((prev) => {
        const before = prev[code];
        const stamped = valid.map((v, i) => ({ t: now - (valid.length - 1 - i) * SAMPLE_MS, v }));
        const history = [...(before ? before.history : []), ...stamped].filter((p) => now - p.t <= HISTORY_MS);
        let fallProbability = before ? before.fallProbability : null;
        if (label && Number.isFinite(Number(probability))) {
          const p = Number(probability);
          fallProbability = label === 'FALL' ? p : 1 - p;
        }
        const prevMetrics = before && Array.isArray(before.metricsHistory) ? before.metricsHistory : [];
        const metricsHistory = [...prevMetrics, { t: now, peakG, fallProbability }].filter((m) => now - m.t <= METRICS_MS);
        return {
          ...prev,
          [code]: { latest: valid[valid.length - 1], history, metricsHistory, peakG, fallProbability, at: now },
        };
      });
    });

    s.on('device:discovered', (list) => setDiscovered(Array.isArray(list) ? list : []));

    return () => {
      s.disconnect();
    };
  }, []);

  const value = useMemo(
    () => ({ socket, connected, live, sensor, discovered }),
    [socket, connected, live, sensor, discovered]
  );
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
