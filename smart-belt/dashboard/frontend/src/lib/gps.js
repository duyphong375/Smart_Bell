import { formatTime, timeAgo } from './format';

// Quá 30 s không có vị trí mới (đai vẫn gửi dữ liệu) = đang mất GPS, chỉ còn vị trí cuối
const GPS_STALE_MS = 30000;

export function hasPosition(d) {
  return d && d.last_lat !== null && d.last_lat !== undefined && d.last_lng !== null && d.last_lng !== undefined;
}

/**
 * Tình trạng vị trí của một đai:
 * - live:  đang có GPS (vị trí mới trong 30 s)
 * - stale: có vị trí cuối nhưng hiện mất GPS (trong nhà, tầng hầm) hoặc đai offline
 * - none:  chưa từng có vị trí
 */
export function gpsStatus(device, now = Date.now()) {
  if (!hasPosition(device)) {
    const sats = device && Number.isFinite(device.gps_sats) ? device.gps_sats : null;
    return {
      kind: 'none',
      label: 'Chưa có vị trí',
      detail: sats ? `Đang thu ${sats} vệ tinh, chờ đủ 4 để định vị` : 'Chưa bắt được GPS',
    };
  }
  const gpsAt = device.last_gps_at ? new Date(device.last_gps_at).getTime() : null;
  const online = device.state && device.state !== 'OFFLINE';
  if (online && gpsAt && now - gpsAt <= GPS_STALE_MS) {
    const sats = Number.isFinite(device.gps_sats) && device.gps_sats > 0 ? `${device.gps_sats} vệ tinh` : 'Có GPS';
    return { kind: 'live', label: sats, detail: `Vị trí cập nhật ${timeAgo(gpsAt, now).toLowerCase()}` };
  }
  const when = gpsAt ? `${formatTime(gpsAt)}, ${timeAgo(gpsAt, now).toLowerCase()}` : 'không rõ thời điểm';
  return {
    kind: 'stale',
    label: online ? 'Mất GPS' : 'Vị trí cuối',
    detail: `Vị trí cuối lúc ${when}`,
  };
}
