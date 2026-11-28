const { Alert, Device, Telemetry } = require('../models');
const telemetryService = require('../services/telemetry.service');
const realtimeService = require('../services/realtime.service');
const alertService = require('../services/alert.service');

/**
 * POST /api/telemetry  (ESP32 gửi mỗi 5 s, xác thực bằng khoá thiết bị, không dùng token người dùng)
 * Body: { code, ts, battery, gps:{lat,lng}|null, gpsSats, acc:[ax,ay,az], gyro:[gx,gy,gz], peakG, samples }
 */
exports.ingest = async (req, res, next) => {
  try {
    const body = req.body || {};
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!code) return res.status(400).json({ message: 'Thiếu mã đai (code)' });

    const device = await Device.findOne({ code }).populate({ path: 'worker', select: 'full_name' });
    if (!device) {
      return res.status(404).json({ message: `Đai ${code} chưa được đăng ký trên web` });
    }

    const record = await telemetryService.saveHttp(device, body);

    // Fallback: nếu MQTT đang mất hoặc chưa gửi gói mới, vẫn giữ trạng thái online & pin/GPS từ HTTP
    const ds = realtimeService.getOrCreate(code);
    if (ds.hasPendingAlert === null) {
      ds.hasPendingAlert = !!(await Alert.exists({ device_id: device._id, status: 'PENDING' }));
    }
    realtimeService.setWorkerInfo(
      code,
      device.worker ? device.worker.id : null,
      device.worker ? device.worker.full_name : null
    );
    const wasOffline = ds.state === 'OFFLINE';
    const mqttStale = !ds.lastSeen || (Date.now() - ds.lastSeen > 4000);
    if (wasOffline || mqttStale) {
      realtimeService.setOnline(code);
      const gps = record.lat !== null && record.lng !== null ? { lat: record.lat, lng: record.lng } : null;
      if (!gps) realtimeService.syncPositionFromDb(code, device);
      realtimeService.updateInfo(code, {
        battery: record.battery,
        lat: gps ? gps.lat : null,
        lng: gps ? gps.lng : null,
        gpsAt: gps ? Date.now() : null,
        gpsSats: record.gps_sats,
      });
      alertService.emitDeviceUpdate(code);
    }

    res.status(201).json({ id: record.id, received_at: record.received_at, server_ts: Date.now() });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/telemetry?code=BELT-000001&source=http|mqtt&limit=20
 */
exports.list = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.code) filter.code = String(req.query.code).toUpperCase();
    if (req.query.source === 'http' || req.query.source === 'mqtt') filter.source = req.query.source;
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const records = await Telemetry.find(filter).sort({ received_at: -1 }).limit(limit);
    res.json(records);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/telemetry/summary?code=BELT-000001
 * Mỗi giao thức: tổng số bản ghi, số bản 1 giờ qua, lần nhận gần nhất
 */
exports.summary = async (req, res, next) => {
  try {
    const match = req.query.code ? { code: String(req.query.code).toUpperCase() } : {};
    const hourAgo = new Date(Date.now() - 3600 * 1000);
    const rows = await Telemetry.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$source',
          total: { $sum: 1 },
          lastHour: { $sum: { $cond: [{ $gte: ['$received_at', hourAgo] }, 1, 0] } },
          last_at: { $max: '$received_at' },
        },
      },
    ]);
    const out = {};
    for (const source of ['http', 'mqtt']) {
      const row = rows.find((r) => r._id === source);
      out[source] = { total: row ? row.total : 0, last_hour: row ? row.lastHour : 0, last_at: row ? row.last_at : null };
    }
    res.json(out);
  } catch (err) {
    next(err);
  }
};
