import axios from 'axios';

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');

const api = axios.create({
  baseURL: `${API_URL}/api`,
  timeout: 10000,
});

/**
 * Lấy câu báo lỗi dễ hiểu từ lỗi axios: { message } của backend, hoặc lỗi mạng
 */
export function errorMessage(err, fallback = 'Có lỗi xảy ra, thử lại sau') {
  if (err && err.response && err.response.data && err.response.data.message) {
    return err.response.data.message;
  }
  if (err && err.code === 'ECONNABORTED') return 'Máy chủ không phản hồi. Kiểm tra backend rồi thử lại.';
  if (err && err.request && !err.response) return `Không kết nối được máy chủ ${API_URL}. Kiểm tra backend đã chạy chưa.`;
  return fallback;
}

export default api;
