import { ALERT_STATUSES, DEVICE_STATES } from '../lib/states';
import { Badge } from './ui/badge';

const DEVICE_VARIANT = {
  NORMAL: 'safe',
  FALL_DETECTED: 'caution',
  ALERT: 'alarm',
  OFFLINE: 'offline',
};

const ALERT_VARIANT = {
  PENDING: 'alarm',
  RESOLVED: 'outline',
  CANCELLED: 'muted',
};

/**
 * Nhãn trạng thái đai: cùng luật màu với ô trên bảng kiểm diện và ghim bản đồ
 */
export function DeviceStatusBadge({ state, className }) {
  const key = DEVICE_STATES[state] ? state : 'OFFLINE';
  return <Badge variant={DEVICE_VARIANT[key]} className={className}>{DEVICE_STATES[key].short}</Badge>;
}

export function AlertStatusBadge({ status }) {
  return <Badge variant={ALERT_VARIANT[status] || 'muted'}>{ALERT_STATUSES[status] || status}</Badge>;
}
