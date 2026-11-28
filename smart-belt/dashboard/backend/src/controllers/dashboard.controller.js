const { Worker, Device, Alert } = require('../models');
const realtimeService = require('../services/realtime.service');
const aiService = require('../services/ai.service');
const alertService = require('../services/alert.service');

/**
 * GET /api/dashboard
 * { totalWorkers, onlineDevices, totalDevices, pendingAlerts, ai, mqttConnected }
 */
exports.getDashboard = async (req, res, next) => {
  try {
    const [totalWorkers, devices, pendingAlerts, ai] = await Promise.all([
      Worker.countDocuments(),
      Device.find().select('code'),
      Alert.countDocuments({ status: 'PENDING' }),
      aiService.healthCheck(),
    ]);
    const totalDevices = devices.length;

    // Đếm đai online từ RAM (chỉ tính đai có trong database)
    let onlineDevices = 0;
    for (const d of devices) {
      const ds = realtimeService.getState(d.code);
      if (ds && ds.state !== 'OFFLINE') onlineDevices++;
    }

    res.json({
      totalWorkers,
      onlineDevices,
      totalDevices,
      pendingAlerts,
      ai,
      mqttConnected: alertService.isMqttConnected(),
    });
  } catch (err) {
    next(err);
  }
};
