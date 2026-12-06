const { isValidObjectId } = require('mongoose');
const { Alert, Device } = require('../models');
const realtimeService = require('./realtime.service');

const FALL_THRESHOLD = parseFloat(process.env.FALL_THRESHOLD) || 0.8;
const CANCEL_TIMEOUT = (parseInt(process.env.CANCEL_TIMEOUT_SEC) || 15) * 1000;
const AUTO_SILENCE_ON_STABLE_Z = process.env.AUTO_SILENCE_ON_STABLE_Z !== 'false';
const STABLE_Z_CANCEL_SEC = Math.max(1, parseInt(process.env.STABLE_Z_CANCEL_SEC, 10) || 3);
const STABLE_Z_RESOLVE_SEC = Math.max(2, parseInt(process.env.STABLE_Z_RESOLVE_SEC, 10) || 3);

function parseUpAxis(spec) {
  const s = String(spec || '+z').trim().toLowerCase();
  const sign = s.startsWith('-') ? -1 : 1;
  const ch = s.replace(/^[+-]/, '');
  const idxMap = { x: 0, y: 1, z: 2 };
  return { index: idxMap[ch] ?? 2, sign };
}

const UP_AXIS = parseUpAxis(process.env.DEVICE_UP);

/**
 * Kiểm tra 1 lô cảm biến (~1 s, 50 mẫu) xem đai đã trở lại thẳng đứng và ổn định chưa.
 * Yêu cầu trục đứng (mặc định +z ≈ +1 g) bình thường, dao động nhỏ và không có đỉnh va chạm/xoay.
 */
function isBatchStableUpright(samples) {
  if (!Array.isArray(samples)) return { stable: false };
  let count = 0;
  let sumUp = 0;
  let minUp = Infinity;
  let maxUp = -Infinity;
  let minSvm = Infinity;
  let peakSvm = 0;
  let sumGyro = 0;

  for (const s of samples) {
    if (!Array.isArray(s) || s.length !== 6 || !s.every(Number.isFinite)) continue;
    const [ax, ay, az, gx, gy, gz] = s;
    const up = s[UP_AXIS.index] * UP_AXIS.sign;
    const svm = Math.sqrt(ax * ax + ay * ay + az * az);
    const gyroMag = Math.sqrt(gx * gx + gy * gy + gz * gz);

    sumUp += up;
    if (up < minUp) minUp = up;
    if (up > maxUp) maxUp = up;
    if (svm < minSvm) minSvm = svm;
    if (svm > peakSvm) peakSvm = svm;
    sumGyro += gyroMag;
    count++;
  }

  if (count < 25) return { stable: false };

  const meanUp = sumUp / count;
  const zRange = maxUp - minUp;
  const meanGyro = sumGyro / count;

  const stable = (
    meanUp >= 0.72 && meanUp <= 1.25 &&
    zRange <= 0.45 &&
    peakSvm <= 1.60 && minSvm >= 0.60 &&
    meanGyro <= 45
  );

  return { stable, meanUp, zRange, peakSvm, meanGyro };
}

function resetBufferAfterClear(ds) {
  ds.buffer = [];
  ds.generation++;
  ds.stableZCount = 0;
}

// Dữ liệu kèm theo mỗi alert gửi cho web (dùng chung cho REST và Socket.IO)
const ALERT_POPULATE = [
  { path: 'device', select: 'code name' },
  { path: 'worker', select: 'code full_name phone emergency_phone team' },
];

// Tham chiếu tới mqttClient và io sẽ được inject
let mqttClient = null;
let io = null;

function init(_mqttClient, _io) {
  mqttClient = _mqttClient;
  io = _io;
}

/**
 * Xử lý khi AI trả kết quả
 * Luồng: NORMAL → (AI: FALL, prob ≥ 0.8) → FALL_DETECTED → (15s) → ALERT
 */
async function handlePrediction(code, prediction, generation) {
  const ds = realtimeService.getState(code);
  if (!ds) return;

  // Kết quả của cửa sổ trước lần CANCEL (AI trả chậm) → bỏ, tránh báo lại cú ngã đã hủy
  if (generation !== undefined && generation !== ds.generation) return;

  // Chỉ xử lý khi đang NORMAL, không có cú ngã chờ hủy và không có cảnh báo chờ xử lý
  if (ds.state !== 'NORMAL' || ds.cancelTimer || ds.hasPendingAlert) return;

  if (prediction.label === 'FALL' && prediction.probability >= FALL_THRESHOLD) {
    // Chuyển sang FALL_DETECTED
    realtimeService.setState(code, 'FALL_DETECTED');
    ds.pendingProbability = prediction.probability;
    ds.cancelDeadlineAt = Date.now() + CANCEL_TIMEOUT;
    ds.alarmEnteredAt = Date.now();
    ds.stableZCount = 0;

    // Đặt timer 15 giây: nếu không hủy → ALERT.
    // Kiểm tra bằng timer (không bằng state) để đai mất kết nối sau cú ngã vẫn được nâng lên ALERT.
    const timer = setTimeout(async () => {
      const currentDs = realtimeService.getState(code);
      if (currentDs && currentDs.cancelTimer === timer) {
        currentDs.cancelTimer = null;
        currentDs.cancelDeadlineAt = null;
        await escalateToAlert(code, 'FALL', prediction.probability);
      }
    }, CANCEL_TIMEOUT);

    realtimeService.setCancelTimer(code, timer);

    // Gửi lệnh bật còi xuống đai
    sendCmd(code, 'BUZZER_ON');

    // Gửi cập nhật trạng thái cho web
    emitDeviceUpdate(code);

    console.log(`⚠ FALL_DETECTED: ${code} (prob: ${Number(prediction.probability).toFixed(2)})`);
  }
}

/**
 * Hủy cảnh báo nghi ngã đang chờ (dùng chung cho bấm nút CANCEL và tự hủy khi Z ổn định)
 */
async function cancelFallDetection(code, note = null) {
  const ds = realtimeService.getState(code);
  if (!ds || !ds.cancelTimer) return false;

  realtimeService.clearCancelTimer(code);
  realtimeService.setState(code, 'NORMAL');
  // Bỏ các mẫu chứa cú va chạm vừa hủy, nếu không cửa sổ trượt kế tiếp sẽ báo ngã lại
  resetBufferAfterClear(ds);

  // Tắt còi
  sendCmd(code, 'BUZZER_OFF');

  // Lưu alert CANCELLED
  try {
    const device = await Device.findOne({ code });
    if (device) {
      const pos = realtimeService.pickPosition(ds, device);
      const alert = await Alert.create({
        device_id: device._id,
        worker_id: device.worker_id,
        type: 'FALL',
        status: 'CANCELLED',
        probability: ds.pendingProbability,
        lat: pos.lat,
        lng: pos.lng,
        note,
      });

      if (io) {
        io.emit('alert:update', await loadAlertForWeb(alert._id));
      }
    }
  } catch (err) {
    console.error('❌ Lỗi lưu alert CANCELLED:', err.message);
  }

  emitDeviceUpdate(code);
  return true;
}

/**
 * Tự động tắt còi khi đang reo do nghi ngã/báo ngã mà chỉ số cảm biến & trục Z ổn định trở lại.
 * Không tự tắt cảnh báo SOS chủ động từ nút bấm.
 */
async function checkAutoSilenceOnStableZ(code, samples) {
  if (!AUTO_SILENCE_ON_STABLE_Z) return false;

  const ds = realtimeService.getState(code);
  if (!ds || (ds.state !== 'FALL_DETECTED' && ds.state !== 'ALERT')) {
    if (ds) ds.stableZCount = 0;
    return false;
  }

  // Bỏ qua chính gói vừa kích hoạt cảnh báo để đợi các giây tiếp theo ổn định thật
  if (ds.alarmEnteredAt && Date.now() - ds.alarmEnteredAt < 800) {
    return false;
  }

  const check = isBatchStableUpright(samples);
  if (!check.stable) {
    ds.stableZCount = 0;
    return false;
  }

  ds.stableZCount = (ds.stableZCount || 0) + 1;

  if (ds.state === 'FALL_DETECTED' && ds.cancelTimer && ds.stableZCount >= STABLE_Z_CANCEL_SEC) {
    const cancelled = await cancelFallDetection(code, 'Tự hủy: chỉ số trục Z ổn định trở lại');
    if (cancelled) {
      console.log(`✅ AUTO-CANCEL: ${code} - trục Z ổn định lại (${check.meanUp.toFixed(2)} g), tự tắt còi`);
    }
    return cancelled;
  }

  if (ds.state === 'ALERT' && ds.stableZCount >= STABLE_Z_RESOLVE_SEC) {
    const device = await Device.findOne({ code });
    if (!device) return false;

    // Giữ nguyên cảnh báo SOS chủ động từ nút BOOT
    const hasPendingSos = await Alert.exists({ device_id: device._id, status: 'PENDING', type: 'SOS' });
    if (hasPendingSos) return false;

    const pendingFalls = await Alert.find({ device_id: device._id, status: 'PENDING', type: 'FALL' });
    if (pendingFalls.length === 0) return false;

    const now = new Date();
    const note = 'Tự tắt: chỉ số trục Z ổn định trở lại';
    await Alert.updateMany(
      { _id: { $in: pendingFalls.map((a) => a._id) } },
      { $set: { status: 'RESOLVED', note, resolved_at: now } }
    );

    ds.hasPendingAlert = false;
    realtimeService.setState(code, 'NORMAL');
    resetBufferAfterClear(ds);
    sendCmd(code, 'BUZZER_OFF');

    if (io) {
      for (const a of pendingFalls) {
        const updated = await loadAlertForWeb(a._id);
        if (updated) io.emit('alert:update', updated);
      }
    }
    emitDeviceUpdate(code);
    console.log(`✅ AUTO-SILENCE: ${code} - trục Z ổn định lại sau báo ngã (${check.meanUp.toFixed(2)} g), tự tắt còi`);
    return true;
  }

  return false;
}

/**
 * Xử lý sự kiện SOS từ đai
 */
async function handleSOS(code) {
  const ds = realtimeService.getOrCreate(code);

  // Đã có cảnh báo chờ xử lý → không tạo trùng, chỉ bật lại còi
  if (ds.hasPendingAlert || ds.state === 'ALERT') {
    sendCmd(code, 'BUZZER_ON');
    console.log(`🆘 SOS: ${code} - đã có cảnh báo đang chờ, bỏ qua bản trùng`);
    return;
  }

  // SOS → ALERT ngay lập tức
  realtimeService.clearCancelTimer(code);
  sendCmd(code, 'BUZZER_ON');
  await escalateToAlert(code, 'SOS', null);

  console.log(`🆘 SOS: ${code}`);
}

/**
 * Xử lý sự kiện CANCEL từ đai (công nhân bấm nhanh hủy báo nhầm)
 */
async function handleCancel(code) {
  const ds = realtimeService.getState(code);
  if (!ds) return;

  if (ds.cancelTimer) {
    await cancelFallDetection(code, null);
    console.log(`✅ CANCEL: ${code} - công nhân hủy báo nhầm`);
  } else if (ds.hasPendingAlert) {
    // Hủy quá muộn: cảnh báo đã gửi lên web → giữ còi kêu tới khi giám sát xử lý
    sendCmd(code, 'BUZZER_ON');
    console.log(`⚠ CANCEL bị từ chối: ${code} đã có cảnh báo chờ xử lý`);
  }
}

/**
 * Nâng cấp lên ALERT: lưu DB, gửi web, giữ còi kêu
 */
async function escalateToAlert(code, type, probability) {
  const ds0 = realtimeService.getOrCreate(code);
  const previousState = ds0.state;
  ds0.cancelDeadlineAt = null;
  realtimeService.setState(code, 'ALERT');
  ds0.hasPendingAlert = true;
  ds0.alarmEnteredAt = Date.now();
  ds0.stableZCount = 0;

  try {
    const device = await Device.findOne({ code });

    if (!device) {
      // Đai vừa bị xoá: không còn gì để cảnh báo
      ds0.hasPendingAlert = false;
      realtimeService.setState(code, previousState === 'OFFLINE' ? 'OFFLINE' : 'NORMAL');
      return;
    }

    const ds = realtimeService.getState(code);

    // GPS mất sóng (trong nhà) → dùng vị trí cuối cùng đã lưu
    const { lat, lng } = realtimeService.pickPosition(ds, device);

    // Thử lưu 3 lần: mất cảnh báo té ngã là lỗi nặng nhất của hệ thống
    let alert = null;
    for (let attempt = 1; !alert; attempt++) {
      try {
        alert = await Alert.create({
          device_id: device._id,
          worker_id: device.worker_id,
          type,
          status: 'PENDING',
          probability,
          lat,
          lng,
        });
      } catch (err) {
        if (attempt >= 3) throw err;
        console.error(`⚠ Lưu alert lỗi (lần ${attempt}), thử lại:`, err.message);
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }

    // Gửi cảnh báo cho web (kèm thông tin đầy đủ, cùng dạng với GET /api/alerts)
    if (io) {
      io.emit('alert:new', await loadAlertForWeb(alert._id));
    }

    console.log(`🚨 ALERT: ${code} - ${type} - alert #${alert.id}`);
  } catch (err) {
    // Không lưu được → trả trạng thái cũ để SOS / lần ngã sau vẫn tạo được cảnh báo
    console.error(`❌ KHÔNG LƯU ĐƯỢC CẢNH BÁO ${type} của ${code}:`, err.message);
    ds0.hasPendingAlert = false;
    realtimeService.setState(code, previousState === 'OFFLINE' ? 'OFFLINE' : 'NORMAL');
    sendCmd(code, 'BUZZER_ON');
  }

  emitDeviceUpdate(code);
}

/**
 * Xử lý khi giám sát bấm "Đã xử lý"
 */
async function resolveAlert(alertId, note) {
  if (!isValidObjectId(alertId)) {
    const err = new Error('Không tìm thấy cảnh báo');
    err.statusCode = 404;
    throw err;
  }

  // Cập nhật nguyên tử: chỉ 1 người giám sát xử lý được 1 cảnh báo PENDING
  const alert = await Alert.findOneAndUpdate(
    { _id: alertId, status: 'PENDING' },
    { $set: { status: 'RESOLVED', note: note || null, resolved_at: new Date() } },
    { new: true }
  ).populate('device');

  if (!alert) {
    const exists = await Alert.exists({ _id: alertId });
    const err = new Error(exists ? 'Cảnh báo đã được xử lý hoặc hủy' : 'Không tìm thấy cảnh báo');
    err.statusCode = exists ? 400 : 404;
    throw err;
  }

  // Gửi lệnh RESOLVED xuống đai
  if (alert.device) {
    const code = alert.device.code;
    sendCmd(code, 'RESOLVED');

    // Chuyển trạng thái về NORMAL (nếu không còn cảnh báo PENDING khác của đai này)
    const ds = realtimeService.getState(code);
    const otherPending = await Alert.countDocuments({ device_id: alert.device_id, status: 'PENDING' });
    if (ds && otherPending === 0) {
      ds.hasPendingAlert = false;
      if (ds.state === 'ALERT') realtimeService.setState(code, 'NORMAL');
    }
    emitDeviceUpdate(code);
  }

  const result = await loadAlertForWeb(alert._id);

  // Gửi cho web
  if (io) {
    io.emit('alert:update', result);
  }

  return result;
}

/**
 * Xoá 1 cảnh báo theo ID. Nếu là cảnh báo PENDING cuối cùng của đai thì tắt còi và đưa đai về NORMAL.
 */
async function deleteAlert(alertId) {
  if (!isValidObjectId(alertId)) {
    const err = new Error('Không tìm thấy cảnh báo');
    err.statusCode = 404;
    throw err;
  }

  const alert = await Alert.findByIdAndDelete(alertId).populate('device');
  if (!alert) {
    const err = new Error('Không tìm thấy cảnh báo');
    err.statusCode = 404;
    throw err;
  }

  if (alert.status === 'PENDING' && alert.device) {
    const code = alert.device.code;
    const otherPending = await Alert.countDocuments({ device_id: alert.device_id, status: 'PENDING' });
    if (otherPending === 0) {
      sendCmd(code, 'BUZZER_OFF');
      const ds = realtimeService.getState(code);
      if (ds) {
        ds.hasPendingAlert = false;
        if (ds.state === 'ALERT') realtimeService.setState(code, 'NORMAL');
      }
      emitDeviceUpdate(code);
    }
  }

  if (io) {
    io.emit('alert:deleted', { id: alert.id, status: alert.status });
  }

  return { id: alert.id, deleted: true };
}

/**
 * Xoá lịch sử cảnh báo đã xử lý / tự hủy (giữ nguyên cảnh báo PENDING đang chờ).
 */
async function clearAlertHistory({ code, status } = {}) {
  const filter = {};
  if (status === 'RESOLVED' || status === 'CANCELLED') {
    filter.status = status;
  } else {
    filter.status = { $in: ['RESOLVED', 'CANCELLED'] };
  }

  if (typeof code === 'string' && code.trim()) {
    const dev = await Device.findOne({ code: code.trim().toUpperCase() }).select('_id');
    if (!dev) return { deletedCount: 0 };
    filter.device_id = dev._id;
  }

  const res = await Alert.deleteMany(filter);
  if (io && res.deletedCount > 0) {
    io.emit('alert:cleared', { code: code || null, status: status || null, deletedCount: res.deletedCount });
  }
  return { deletedCount: res.deletedCount };
}

/**
 * Lấy alert kèm device + worker, cùng dạng với GET /api/alerts
 */
async function loadAlertForWeb(alertId) {
  const alert = await Alert.findById(alertId).populate(ALERT_POPULATE);
  return alert ? alert.toJSON() : null;
}

/**
 * Gửi lệnh MQTT xuống đai
 */
function sendCmd(code, cmd) {
  if (mqttClient && mqttClient.connected) {
    const topic = `smartbelt/${code}/cmd`;
    mqttClient.publish(topic, JSON.stringify({ cmd }), { qos: 1 });
    console.log(`📤 CMD: ${topic} → ${cmd}`);
  }
}

/**
 * Gửi cập nhật trạng thái thiết bị qua Socket.IO
 */
function emitDeviceUpdate(code) {
  if (!io) return;
  const ds = realtimeService.getState(code);
  if (!ds) return;

  io.emit('device:update', toDeviceUpdate(code, ds));
}

function isMqttConnected() {
  return Boolean(mqttClient && mqttClient.connected);
}

/**
 * Dữ liệu sự kiện device:update (dùng chung cho socket.js)
 */
function toDeviceUpdate(code, ds) {
  return {
    code,
    state: ds.state,
    battery: ds.battery,
    lat: ds.lat,
    lng: ds.lng,
    workerName: ds.workerName,
    workerId: ds.workerId,
    lastSeen: ds.lastSeen,
    gpsAt: ds.gpsAt,
    gpsSats: ds.gpsSats,
    cancelDeadlineAt: ds.cancelDeadlineAt || null,
  };
}

module.exports = {
  init,
  handlePrediction,
  checkAutoSilenceOnStableZ,
  isBatchStableUpright,
  handleSOS,
  handleCancel,
  resolveAlert,
  deleteAlert,
  clearAlertHistory,
  sendCmd,
  isMqttConnected,
  emitDeviceUpdate,
  toDeviceUpdate,
  ALERT_POPULATE,
};
