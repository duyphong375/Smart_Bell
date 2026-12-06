const mqtt = require('mqtt');
const { Device, Alert } = require('../models');
const realtimeService = require('../services/realtime.service');
const aiService = require('../services/ai.service');
const alertService = require('../services/alert.service');
const telemetryService = require('../services/telemetry.service');

let client = null;

// Ghi DB tối đa mỗi 10 s; riêng vị trí mới (dịch > 5 m hoặc lần đầu có GPS) ghi sớm sau 2 s
const DB_THROTTLE_MS = 10000;
const DB_MOVE_THROTTLE_MS = 2000;
const MOVE_SAVE_METERS = 5;

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Ghi trạng thái RAM (pin, vị trí cuối, lần cuối online/GPS) xuống DB.
 * Gọi định kỳ khi có data và NGAY khi đai offline để không mất vị trí cuối.
 */
async function persistDevice(code) {
  const ds = realtimeService.getState(code);
  if (!ds) return;
  ds.lastDbUpdate = Date.now();
  const set = {};
  if (ds.battery !== null) set.battery = ds.battery;
  if (ds.lastSeen) set.last_seen_at = new Date(ds.lastSeen);
  if (ds.lat !== null && ds.lng !== null && ds.gpsAt) {
    set.last_lat = ds.lat;
    set.last_lng = ds.lng;
    set.last_gps_at = new Date(ds.gpsAt);
    ds.savedLat = ds.lat;
    ds.savedLng = ds.lng;
  }
  if (Object.keys(set).length === 0) return;
  try {
    await Device.updateOne({ code }, { $set: set });
  } catch (err) {
    console.error(`❌ Lưu trạng thái ${code} lỗi:`, err.message);
  }
}

// Mã đai hợp lệ trong topic: BELT-001, BELT-XX0H65...
const CODE_PATTERN = /^[A-Z0-9-]{3,20}$/;

// Xử lý tuần tự từng đai để tránh race condition khi nhiều gói MQTT đến dồn dập lúc reconnect
const deviceQueues = new Map();
// Hàng đợi ghi MongoDB chạy nền riêng, không chặn luồng đẩy dữ liệu realtime lên Web
const dbWriteQueues = new Map();

function enqueueDeviceTask(code, task) {
  const prev = deviceQueues.get(code) || Promise.resolve();
  const next = prev.then(task, task);
  deviceQueues.set(code, next);
  next.finally(() => {
    if (deviceQueues.get(code) === next) deviceQueues.delete(code);
  });
  return next;
}

function enqueueBackgroundDb(code, task) {
  const prev = dbWriteQueues.get(code) || Promise.resolve();
  const next = prev.then(task, task).catch((err) => {
    console.error(`❌ Ghi DB nền ${code} lỗi:`, err.message);
  });
  dbWriteQueues.set(code, next);
  next.finally(() => {
    if (dbWriteQueues.get(code) === next) dbWriteQueues.delete(code);
  });
}

async function resolveDevice(code) {
  const cached = realtimeService.getCachedDevice(code);
  if (cached) return cached;
  const device = await Device.findOne({ code }).populate({ path: 'worker', select: 'full_name' });
  if (device) realtimeService.setCachedDevice(code, device);
  return device;
}

/**
 * Khởi tạo MQTT client, subscribe tất cả topic đai
 * @param {object} io - Socket.IO instance
 */
function init(io) {
  const MQTT_URL = process.env.MQTT_URL || 'mqtt://localhost:1883';

  client = mqtt.connect(MQTT_URL, {
    clientId: `smartbelt-backend-${Date.now()}`,
    clean: true,
    reconnectPeriod: 5000,
  });

  // Inject vào alert service
  alertService.init(client, io);
  telemetryService.init(io);

  client.on('connect', () => {
    console.log('✅ MQTT connected to', MQTT_URL);

    // Subscribe tất cả topic smartbelt
    client.subscribe('smartbelt/+/data', { qos: 0 });
    client.subscribe('smartbelt/+/event', { qos: 1 });
    client.subscribe('smartbelt/+/status', { qos: 1 });

    console.log('📡 Subscribed: smartbelt/+/data, event, status');
  });

  client.on('message', (topic, message) => {
    let code;
    let type;
    let payload;
    try {
      // Parse topic: smartbelt/{code}/{type}
      const parts = topic.split('/');
      if (parts.length !== 3 || parts[0] !== 'smartbelt') return;

      code = parts[1];    // e.g., BELT-001
      type = parts[2];    // data | event | status | cmd
      if (!['data', 'event', 'status'].includes(type)) return;
      if (!CODE_PATTERN.test(code)) return;

      // Retained message rỗng (xoá retain) → bỏ qua
      if (message.length === 0) return;
      payload = JSON.parse(message.toString());
    } catch (err) {
      console.error('❌ MQTT message error:', err.message);
      return;
    }

    enqueueDeviceTask(code, async () => {
      try {
        // Kiểm tra đai có trong DB (dùng cache RAM)
        const device = await resolveDevice(code);

        if (!device) {
          // Đai chưa đăng ký → không xử lý dữ liệu (bảo mật mức giữa kỳ),
          // nhưng ghi nhận để web gợi ý "Thêm đai" thay vì bỏ qua âm thầm.
          // Bỏ qua retained {"online":false} của đai lạ đã tắt từ lâu.
          if (type === 'status' && payload.online === false) return;
          const isNew = realtimeService.recordUnknown(code, type, payload);
          if (isNew) {
            console.log(`❓ Đai chưa đăng ký: ${code} (thêm trên web để bắt đầu nhận dữ liệu)`);
          }
          if (io) io.emit('device:discovered', realtimeService.getUnknownDevices());
          return;
        }

        // Lần đầu thấy đai từ khi backend khởi động: còn cảnh báo PENDING trong DB không?
        const ds = realtimeService.getOrCreate(code);
        if (ds.hasPendingAlert === null) {
          ds.hasPendingAlert = !!(await Alert.exists({ device_id: device._id, status: 'PENDING' }));
        }

        // Cập nhật thông tin worker vào RAM (null khi đai chưa gán)
        realtimeService.setWorkerInfo(
          code,
          device.worker ? device.worker.id : null,
          device.worker ? device.worker.full_name : null
        );

        switch (type) {
          case 'data':
            await handleData(code, payload, device, io);
            break;
          case 'event':
            await handleEvent(code, payload);
            break;
          case 'status':
            await handleStatus(code, payload, device, io);
            break;
        }
      } catch (err) {
        console.error('❌ MQTT message error:', err.message);
      }
    });
  });

  client.on('error', (err) => {
    console.error('❌ MQTT error:', err.message);
  });

  client.on('reconnect', () => {
    console.log('🔄 MQTT reconnecting...');
  });

  // Kiểm tra offline & xả telemetry MQTT quá hạn mỗi 5 giây
  setInterval(() => {
    realtimeService.checkOfflineDevices((code) => {
      console.log(`📴 OFFLINE: ${code}`);
      persistDevice(code);
      alertService.emitDeviceUpdate(code);
    });
    telemetryService.flushStaleMqtt().catch((err) => {
      console.error('❌ Flush telemetry MQTT lỗi:', err.message);
    });
  }, 5000);

  return client;
}

/**
 * Xử lý data message (mỗi giây từ đai)
 * { ts, battery, gps: { lat, lng }, samples: [[ax,ay,az,gx,gy,gz], ...50] }
 */
async function handleData(code, payload, device, io) {
  const { samples } = payload;
  const battery = Number.isFinite(payload.battery) ? Math.max(0, Math.min(100, Math.round(payload.battery))) : null;
  // gps = null khi chưa bắt được sóng → giữ vị trí cũ
  const gps = payload.gps && Number.isFinite(payload.gps.lat) && Number.isFinite(payload.gps.lng)
    && !(payload.gps.lat === 0 && payload.gps.lng === 0)
    ? payload.gps
    : null;

  // Cập nhật online
  realtimeService.setOnline(code);

  // Vị trí trong DB mới hơn hoặc bằng RAM (lần đầu từ khi backend khởi động, hoặc DB bị cập nhật từ ngoài)
  // → dùng DB để bản đồ hiện đúng vị trí cuối đã lưu
  const ds = realtimeService.getState(code);
  if (!gps) realtimeService.syncPositionFromDb(code, device);

  // Cập nhật GPS + pin vào RAM
  const gpsSats = Number.isFinite(payload.gpsSats) ? payload.gpsSats : null;
  realtimeService.updateInfo(code, {
    battery,
    lat: gps ? gps.lat : null,
    lng: gps ? gps.lng : null,
    gpsAt: gps ? Date.now() : null,
    gpsSats,
  });

  // Thêm samples vào buffer và chạy AI trước khi làm các tác vụ ghi DB nặng
  let prediction = null;
  if (samples && Array.isArray(samples)) {
    const window = realtimeService.addSamples(code, samples);
    const generation = ds.generation;
    if (window) {
      prediction = await aiService.predict(window);
    }

    // Gửi mẫu cảm biến cho web ngay lập tức (không chờ ghi MongoDB Atlas)
    if (io) {
      io.emit('device:sensor', {
        code,
        samples,
        label: prediction ? prediction.label : null,
        probability: prediction ? prediction.probability : null,
      });
    }

    // Lưu lịch sử ngắn hạn vào RAM để client mới mở trang thấy đồ thị ngay lập tức
    realtimeService.recordSensorSnapshot(code, samples, prediction);

    // Xử lý kết quả prediction
    if (prediction) {
      await alertService.handlePrediction(code, prediction, generation);
    }

    // Nếu còi đang kêu do nghi ngã/báo ngã mà chỉ số & trục Z đã ổn định trở lại → tự tắt còi
    await alertService.checkAutoSilenceOnStableZ(code, samples);
  }

  // Gửi device update cho web ngay lập tức
  alertService.emitDeviceUpdate(code);

  // Đẩy việc ghi trạng thái Device & Telemetry MQTT xuống DB sang hàng đợi nền
  const sinceDb = Date.now() - ds.lastDbUpdate;
  const moved = gps && (ds.savedLat === null
    || distanceMeters(ds.savedLat, ds.savedLng, gps.lat, gps.lng) > MOVE_SAVE_METERS);
  if (sinceDb > DB_THROTTLE_MS || (moved && sinceDb > DB_MOVE_THROTTLE_MS)) {
    ds.lastDbUpdate = Date.now();
    enqueueBackgroundDb(code, () => persistDevice(code));
  }

  if (samples && Array.isArray(samples)) {
    enqueueBackgroundDb(code, () => telemetryService.recordMqtt(device, {
      ts: payload.ts, battery, gps, gpsSats, samples, prediction,
    }));
  }
}

/**
 * Xử lý event message (nút bấm trên đai)
 * { ts, type: "SOS" | "CANCEL" }
 */
async function handleEvent(code, payload) {
  const { type } = payload;
  realtimeService.setOnline(code);

  switch (type) {
    case 'SOS':
      await alertService.handleSOS(code);
      break;
    case 'CANCEL':
      await alertService.handleCancel(code);
      break;
    default:
      console.log(`⚠ Unknown event type: ${type} from ${code}`);
  }
}

/**
 * Xử lý status message (online/offline)
 * { online: true|false }
 */
async function handleStatus(code, payload, device, io) {
  if (payload.online) {
    realtimeService.setOnline(code);
    console.log(`🟢 ONLINE: ${code}`);
  } else {
    realtimeService.setOffline(code);
    console.log(`📴 OFFLINE (Last Will): ${code}`);
    await persistDevice(code);
  }

  alertService.emitDeviceUpdate(code);
}

/**
 * Lấy MQTT client instance
 */
function getClient() {
  return client;
}

module.exports = { init, getClient };
