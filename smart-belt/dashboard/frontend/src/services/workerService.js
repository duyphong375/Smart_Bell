import api from './api';

export async function getWorkers() {
  const { data } = await api.get('/workers');
  return data;
}

export async function createWorker(worker) {
  const { data } = await api.post('/workers', worker);
  return data;
}

export async function updateWorker(id, worker) {
  const { data } = await api.put(`/workers/${id}`, worker);
  return data;
}

export async function deleteWorker(id) {
  const { data } = await api.delete(`/workers/${id}`);
  return data;
}
