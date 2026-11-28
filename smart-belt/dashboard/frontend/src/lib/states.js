// Nhãn và thứ tự trạng thái đai (docs/02 §4). Màu nằm ở CSS: .tag--{STATE}, .map-tag--{STATE}
export const DEVICE_STATES = {
  NORMAL: { label: 'An toàn', short: 'An toàn' },
  FALL_DETECTED: { label: 'Nghi ngã, chờ hủy', short: 'Nghi ngã' },
  ALERT: { label: 'Báo động', short: 'Báo động' },
  OFFLINE: { label: 'Mất kết nối', short: 'Mất kết nối' },
};

// Mức ưu tiên khi sắp xếp: nguy hiểm lên trước
export const STATE_RANK = { ALERT: 0, FALL_DETECTED: 1, NORMAL: 2, OFFLINE: 3 };

export const ALERT_TYPES = {
  FALL: 'Té ngã',
  SOS: 'SOS',
};

export const ALERT_STATUSES = {
  PENDING: 'Chưa xử lý',
  RESOLVED: 'Đã xử lý',
  CANCELLED: 'Công nhân tự hủy',
};

export function stateOf(device) {
  return device && DEVICE_STATES[device.state] ? device.state : 'OFFLINE';
}
