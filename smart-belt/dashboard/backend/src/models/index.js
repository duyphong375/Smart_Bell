const User = require('./user.model');
const Worker = require('./worker.model');
const Device = require('./device.model');
const Alert = require('./alert.model');
const Telemetry = require('./telemetry.model');

// Quan hệ (khai báo bằng virtual populate trong từng model):
//   Worker 1 ---- 0..1 Device   (device.worker_id)
//   Device 1 ---- n Alert       (alert.device_id)
//   Worker 1 ---- n Alert       (alert.worker_id)
//   Device 1 ---- n Telemetry   (telemetry.device_id): lịch sử cảm biến qua HTTP và MQTT

module.exports = {
  User,
  Worker,
  Device,
  Alert,
  Telemetry,
};
