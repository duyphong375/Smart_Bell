import { useCallback, useEffect, useMemo, useState } from 'react';
import * as deviceService from '../services/deviceService';
import { errorMessage } from '../services/api';
import { useRealtime } from '../context/RealtimeContext';

// Tải lại danh sách định kỳ: vị trí cuối trong DB có thể đổi từ ngoài (sửa tay, backend khác ghi vào)
const REFRESH_MS = 10000;

/**
 * Vị trí mới hơn giữa realtime và REST theo thời điểm GPS; hoà thì lấy REST (đã đọc từ DB).
 */
function pickPosition(device, live) {
  const liveHas = live.lat != null && live.lng != null;
  const restHas = device.last_lat != null && device.last_lng != null;
  const restAt = device.last_gps_at ? new Date(device.last_gps_at).getTime() : null;
  if (liveHas && (!restHas || (live.gpsAt && (restAt === null || live.gpsAt > restAt)))) {
    return { last_lat: live.lat, last_lng: live.lng, last_gps_at: live.gpsAt ? new Date(live.gpsAt).toISOString() : null };
  }
  return { last_lat: device.last_lat, last_lng: device.last_lng, last_gps_at: device.last_gps_at };
}

/**
 * Gộp dữ liệu REST với cập nhật realtime (device:update)
 */
function mergeLive(device, live) {
  if (!live) return device;
  return {
    ...device,
    state: live.state,
    battery: live.battery ?? device.battery,
    ...pickPosition(device, live),
    last_seen_at: live.lastSeen ? new Date(live.lastSeen).toISOString() : device.last_seen_at,
    gps_sats: live.state === 'OFFLINE' ? null : (live.gpsSats ?? device.gps_sats),
    cancelDeadlineAt: live.cancelDeadlineAt ?? null,
  };
}

export function useDevices() {
  const { live, connected } = useRealtime();
  const [raw, setRaw] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      setRaw(await deviceService.getDevices());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Không tải được danh sách đai'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Nối lại socket (backend khởi động lại, rớt mạng) → trạng thái RAM có thể đã khác → tải lại
  useEffect(() => {
    if (connected) reload();
  }, [connected, reload]);

  // Định kỳ và khi quay lại tab: lấy vị trí cuối mới nhất trong DB
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);

  const devices = useMemo(
    () => raw.map((d) => mergeLive(d, live[d.code])),
    [raw, live]
  );

  const create = useCallback(async (data) => {
    const created = await deviceService.createDevice(data);
    await reload();
    return created;
  }, [reload]);

  const update = useCallback(async (id, data) => {
    const updated = await deviceService.updateDevice(id, data);
    await reload();
    return updated;
  }, [reload]);

  const remove = useCallback(async (id) => {
    await deviceService.deleteDevice(id);
    await reload();
  }, [reload]);

  const assign = useCallback(async (id, workerId) => {
    const updated = await deviceService.assignDevice(id, workerId);
    await reload();
    return updated;
  }, [reload]);

  const sendCommand = useCallback(async (id, cmd) => {
    return deviceService.sendDeviceCommand(id, cmd);
  }, []);

  return { devices, loading, error, reload, create, update, remove, assign, sendCommand };
}
