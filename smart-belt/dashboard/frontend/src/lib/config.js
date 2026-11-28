function parseCenter(value) {
  const parts = String(value || '').split(',').map(Number);
  return parts.length === 2 && parts.every(Number.isFinite) ? parts : [16.0738, 108.1499];
}

export const MAP_CENTER = parseCenter(import.meta.env.VITE_MAP_CENTER);
export const SITE_NAME = import.meta.env.VITE_SITE_NAME || 'Đại học Bách khoa - Đại học Đà Nẵng';

// Đề tài và nhóm thực hiện (hiện ở header và trang đăng nhập)
export const PROJECT_TITLE = 'Đai thông minh AIoT giám sát an toàn công nhân công trình';
export const PROJECT_SUBTITLE = 'Phát hiện té ngã và cảnh báo khẩn cấp';
export const TEAM = [
  { name: 'Nguyễn Phước Bảo Minh', className: '23DT2' },
  { name: 'Vương Anh Minh', className: '23DT2' },
  { name: 'Phan Hoàng Long', className: '23DT4' },
];
