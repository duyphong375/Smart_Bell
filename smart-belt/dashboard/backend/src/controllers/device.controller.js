const { isValidObjectId } = require('mongoose');
const { Device, Worker, Alert } = require('../models');
const realtimeService = require('../services/realtime.service');
const alertService = require('../services/alert.service');

// Mã đai phải trùng {code} trong topic MQTT: smartbelt/{code}/...  (ví dụ BELT-001, BELT-XX0H65)
const CODE_PATTERN = /^BELT-[A-Z0-9]{1,15}$/;

/**
 * Chuẩn hoá mã đai: bỏ khoảng trắng, viết hoa
 */
function normalizeCode(code) {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

async function findDevice(id) {
  if (!isValidObjectId(id)) return null;
  return Device.findById(id);
}

function validateCode(code) {
  if (!code) return 'Mã đai là bắt buộc';
  if (!CODE_PATTERN.test(code)) {
    return 'Mã đai phải có dạng BELT-xxx (chữ in hoa và số), ví dụ BELT-001, và trùng DEVICE_CODE trong firmware';
  }
  return null;
}

/**
 * Gộp dữ liệu DB với trạng thái realtime trong RAM (pin, vị trí, lần cuối online mới hơn DB)
 */
function withRealtime(device) {
  const json = device.toJSON();
  const ds = realtimeService.getState(device.code);
  if (!ds) return { ...json, state: 'OFFLINE' };
  const pos = realtimeService.pickPosition(ds, json);
  return {
    ...json,
    state: ds.state,
    battery: ds.battery !== null ? ds.battery : json.battery,
    last_lat: pos.lat,
    last_lng: pos.lng,
    last_seen_at: ds.lastSeen ? new Date(ds.lastSeen) : json.last_seen_at,
    last_gps_at: pos.gpsAt ? new Date(pos.gpsAt) : null,
    gps_sats: ds.state === 'OFFLINE' ? null : ds.gpsSats,
    cancelDeadlineAt: ds.cancelDeadlineAt || null,
  };
}

/**
 * GET /api/devices
 */
exports.getAll = async (req, res, next) => {
  try {
    const devices = await Device.find()
      .populate({ path: 'worker', select: 'code full_name phone team emergency_phone' })
      .sort({ code: 1 });
    res.json(devices.map(withRealtime));
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/devices/discovered
 * Đai đang gửi MQTT nhưng chưa có trong database (gợi ý thêm nhanh trên web)
 */
exports.getDiscovered = (req, res) => {
  res.json(realtimeService.getUnknownDevices());
};

/**
 * GET /api/devices/:id
 */
exports.getById = async (req, res, next) => {
  try {
    const device = await findDevice(req.params.id);
    if (!device) {
      return res.status(404).json({ message: 'Không tìm thấy đai lưng' });
    }
    await device.populate('worker');
    res.json(withRealtime(device));
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/devices
 * { code, name }
 */
exports.create = async (req, res, next) => {
  try {
    const code = normalizeCode(req.body.code);
    const error = validateCode(code);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const existing = await Device.exists({ code });
    if (existing) {
      return res.status(400).json({ message: `Mã đai ${code} đã tồn tại` });
    }

    const name = typeof req.body.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : null;

    const device = await Device.create({ code, name });
    realtimeService.invalidateDeviceCache(code);

    // Đai này có thể đang gửi dữ liệu từ trước (nằm trong danh sách "chưa đăng ký") → từ giờ backend xử lý
    realtimeService.forgetUnknown(code);
    const io = req.app.get('io');
    if (io) io.emit('device:discovered', realtimeService.getUnknownDevices());

    res.status(201).json(withRealtime(device));
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/devices/:id
 * { code, name }
 */
exports.update = async (req, res, next) => {
  try {
    const device = await findDevice(req.params.id);
    if (!device) {
      return res.status(404).json({ message: 'Không tìm thấy đai lưng' });
    }

    const updates = {};

    if (req.body.code !== undefined) {
      const code = normalizeCode(req.body.code);
      const error = validateCode(code);
      if (error) {
        return res.status(400).json({ message: error });
      }
      if (code !== device.code) {
        const existing = await Device.exists({ code });
        if (existing) {
          return res.status(400).json({ message: `Mã đai ${code} đã tồn tại` });
        }
        const ds = realtimeService.getState(device.code);
        if (ds && (ds.state === 'FALL_DETECTED' || ds.state === 'ALERT')) {
          return res.status(400).json({ message: 'Đai đang có cảnh báo, xử lý xong rồi mới đổi mã' });
        }
        updates.code = code;
      }
    }

    if (req.body.name !== undefined) {
      updates.name = typeof req.body.name === 'string' && req.body.name.trim() ? req.body.name.trim() : null;
    }

    const oldCode = device.code;
    device.set(updates);
    await device.save();

    if (updates.code) {
      realtimeService.renameDevice(oldCode, updates.code);
    } else {
      realtimeService.invalidateDeviceCache(device.code);
    }

    await device.populate('worker');
    res.json(withRealtime(device));
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/devices/:id
 */
exports.delete = async (req, res, next) => {
  try {
    const device = await findDevice(req.params.id);
    if (!device) {
      return res.status(404).json({ message: 'Không tìm thấy đai lưng' });
    }

    // Không xoá khi còn cảnh báo chưa xử lý. Lịch sử cảnh báo đã xử lý được giữ lại.
    const pending = await Alert.countDocuments({ device_id: device._id, status: 'PENDING' });
    if (pending > 0) {
      return res.status(400).json({ message: 'Đai đang có cảnh báo chưa xử lý, xử lý xong rồi mới xoá' });
    }

    const ds = realtimeService.getState(device.code);
    if (ds && ds.cancelTimer) {
      return res.status(400).json({ message: 'Đai đang báo nghi ngã, chờ 15 giây rồi mới xoá' });
    }

    const code = device.code;
    await device.deleteOne();
    realtimeService.removeDevice(code);

    res.json({ message: 'Đã xoá đai lưng' });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/devices/:id/assign
 * { workerId } gán đai; { workerId: null } bỏ gán
 */
exports.assign = async (req, res, next) => {
  try {
    const device = await findDevice(req.params.id);
    if (!device) {
      return res.status(404).json({ message: 'Không tìm thấy đai lưng' });
    }

    const { workerId } = req.body;

    if (workerId !== null && workerId !== undefined && workerId !== '') {
      // Kiểm tra worker tồn tại
      const worker = isValidObjectId(workerId) ? await Worker.findById(workerId) : null;
      if (!worker) {
        return res.status(404).json({ message: 'Không tìm thấy công nhân' });
      }

      // Kiểm tra worker chưa có đai khác
      const existingDevice = await Device.findOne({ worker_id: worker._id });
      if (existingDevice && !existingDevice._id.equals(device._id)) {
        return res.status(400).json({ message: `Công nhân đã được gán đai ${existingDevice.code}` });
      }

      device.worker_id = worker._id;
      await device.save();
      realtimeService.invalidateDeviceCache(device.code);
      realtimeService.setWorkerInfo(device.code, worker.id, worker.full_name);
    } else {
      device.worker_id = null;
      await device.save();
      realtimeService.invalidateDeviceCache(device.code);
      realtimeService.setWorkerInfo(device.code, null, null);
    }

    // Bản đồ cập nhật tên người đeo ngay
    alertService.emitDeviceUpdate(device.code);

    // Trả về kèm worker
    await device.populate('worker');
    res.json(withRealtime(device));
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/devices/:id/command
 * { cmd: 'BUZZER_ON' | 'BUZZER_OFF' } gửi lệnh kiểm tra còi xuống đai qua MQTT
 */
exports.sendCommand = async (req, res, next) => {
  try {
    const device = await findDevice(req.params.id);
    if (!device) {
      return res.status(404).json({ message: 'Không tìm thấy đai lưng' });
    }

    const cmd = typeof req.body.cmd === 'string' ? req.body.cmd.trim().toUpperCase() : '';
    if (!['BUZZER_ON', 'BUZZER_OFF'].includes(cmd)) {
      return res.status(400).json({ message: 'Lệnh phải là BUZZER_ON hoặc BUZZER_OFF' });
    }

    if (!alertService.isMqttConnected()) {
      return res.status(503).json({ message: 'MQTT broker chưa kết nối, không thể gửi lệnh tới đai' });
    }

    alertService.sendCmd(device.code, cmd);
    res.json({ ok: true, code: device.code, cmd });
  } catch (err) {
    next(err);
  }
};
