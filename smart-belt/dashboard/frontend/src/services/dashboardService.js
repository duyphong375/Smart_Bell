import api from './api';

export async function getDashboardStatus() {
  const { data } = await api.get('/dashboard');
  return data;
}
