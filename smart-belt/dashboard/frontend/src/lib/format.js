const timeFmt = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dateTimeFmt = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
});

export function formatTime(value) {
  if (!value) return '';
  return timeFmt.format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '';
  return dateTimeFmt.format(new Date(value));
}

/**
 * "12 giây trước", "5 phút trước"... dùng cho lần cuối online
 */
export function timeAgo(value, now = Date.now()) {
  if (!value) return 'Chưa từng kết nối';
  const sec = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000));
  if (sec < 5) return 'Vừa xong';
  if (sec < 60) return `${sec} giây trước`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} giờ trước`;
  return formatDateTime(value);
}

/**
 * Tên ngắn trên thẻ: "Lê Hoàng Cường" → "Hoàng Cường"
 */
export function shortName(fullName) {
  if (!fullName) return '';
  const parts = fullName.trim().split(/\s+/);
  return parts.length <= 2 ? fullName : parts.slice(-2).join(' ');
}

export function formatPhone(phone) {
  if (!phone) return '';
  const d = String(phone).replace(/\D/g, '');
  if (d.length === 10) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return phone;
}

export function telHref(phone) {
  return `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
}

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}
