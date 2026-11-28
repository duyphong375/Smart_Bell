import api from './api';

/**
 * Lấy danh sách cảnh báo theo bộ lọc:
 * nhận string status ('PENDING'|'RESOLVED'|'CANCELLED') hoặc object { status, type, from, to, q, limit }
 */
export async function getAlerts(filters) {
  let params = {};
  if (typeof filters === 'string') {
    if (filters) params = { status: filters };
  } else if (filters && typeof filters === 'object') {
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== null && v !== '') params[k] = v;
    }
  }
  const { data } = await api.get('/alerts', { params });
  return data;
}

export async function getAlertStats(days = 7, code) {
  const params = { days };
  if (code) params.code = code;
  const { data } = await api.get('/alerts/stats', { params });
  return data;
}

export async function resolveAlert(id, note) {
  const { data } = await api.put(`/alerts/${id}/resolve`, { note });
  return data;
}

export async function deleteAlert(id) {
  const { data } = await api.delete(`/alerts/${id}`);
  return data;
}

export async function clearAlertHistory(params = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') clean[k] = v;
  }
  const { data } = await api.delete('/alerts', { params: clean });
  return data;
}
