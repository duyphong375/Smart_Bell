import api from './api';

export async function getDevices() {
  const { data } = await api.get('/devices');
  return data;
}

// Đai đang gửi MQTT nhưng chưa có trong database
export async function getDiscoveredDevices() {
  const { data } = await api.get('/devices/discovered');
  return data;
}

export async function createDevice(device) {
  const { data } = await api.post('/devices', device);
  return data;
}

export async function updateDevice(id, device) {
  const { data } = await api.put(`/devices/${id}`, device);
  return data;
}

export async function deleteDevice(id) {
  const { data } = await api.delete(`/devices/${id}`);
  return data;
}

// workerId = null để bỏ gán
export async function assignDevice(id, workerId) {
  const { data } = await api.put(`/devices/${id}/assign`, { workerId });
  return data;
}

// cmd: 'BUZZER_ON' | 'BUZZER_OFF'
export async function sendDeviceCommand(id, cmd) {
  const { data } = await api.post(`/devices/${id}/command`, { cmd });
  return data;
}
