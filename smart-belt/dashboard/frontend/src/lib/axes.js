// Màu 3 trục (đã kiểm tra mù màu, bản sáng và tối khai báo ở index.css --axis-*). Không dùng
// xanh lá/vàng/đỏ/xám: các màu đó dành riêng cho trạng thái đai.
export const AXES = [
  { key: 'x', label: 'X', color: 'var(--axis-x)' },
  { key: 'y', label: 'Y', color: 'var(--axis-y)' },
  { key: 'z', label: 'Z', color: 'var(--axis-z)' },
];

// Vị trí kênh trong mẫu [ax, ay, az, gx, gy, gz] (docs/02 §4)
export const ACCEL = { channels: [0, 1, 2], unit: 'g', title: 'Gia tốc', digits: 2, minSpan: 2.4 };
export const GYRO = { channels: [3, 4, 5], unit: '°/s', title: 'Con quay', digits: 1, minSpan: 120 };

export function formatAxis(value, digits) {
  if (!Number.isFinite(value)) return '-';
  const s = value.toFixed(digits);
  // Dấu trừ đúng chuẩn chữ, số dương có dấu + để các cột thẳng hàng
  return value < 0 ? `−${s.slice(1)}` : `+${s}`;
}
