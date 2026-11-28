import api from './api';

// Lịch sử cảm biến đã lưu trong database, lọc theo đai và giao thức (http | mqtt)
export async function getTelemetry(code, source, limit = 8) {
  const { data } = await api.get('/telemetry', { params: { code, source, limit } });
  return data;
}

export async function getTelemetrySummary(code) {
  const { data } = await api.get('/telemetry/summary', { params: { code } });
  return data;
}
