const { isValidObjectId } = require('mongoose');
const { Worker, Device } = require('../models');
const realtimeService = require('../services/realtime.service');
const alertService = require('../services/alert.service');

const FIELDS = ['code', 'full_name', 'phone', 'team', 'emergency_phone'];

/**
 * Lấy các field hợp lệ từ body, chuỗi rỗng → null
 */
function pickFields(body) {
  const data = {};
  for (const f of FIELDS) {
    if (body[f] === undefined) continue;
    const v = typeof body[f] === 'string' ? body[f].trim() : body[f];
    data[f] = v === '' ? null : v;
  }
  return data;
}

async function findWorker(id) {
  if (!isValidObjectId(id)) return null;
  return Worker.findById(id);
}

/**
 * GET /api/workers
 */
exports.getAll = async (req, res, next) => {
  try {
    const workers = await Worker.find()
      .populate({ path: 'device', select: 'code name' })
      .sort({ createdAt: -1 });
    res.json(workers);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/workers/:id
 */
exports.getById = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: 'Không tìm thấy công nhân' });
    }
    const worker = await Worker.findById(req.params.id).populate('device');
    if (!worker) {
      return res.status(404).json({ message: 'Không tìm thấy công nhân' });
    }
    res.json(worker);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/workers
 */
exports.create = async (req, res, next) => {
  try {
    const data = pickFields(req.body);

    if (!data.code || !data.full_name) {
      return res.status(400).json({ message: 'Mã và họ tên là bắt buộc' });
    }

    const worker = await Worker.create(data);
    res.status(201).json(worker);
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/workers/:id
 */
exports.update = async (req, res, next) => {
  try {
    const worker = await findWorker(req.params.id);
    if (!worker) {
      return res.status(404).json({ message: 'Không tìm thấy công nhân' });
    }

    const data = pickFields(req.body);
    if (data.code === null || data.full_name === null) {
      return res.status(400).json({ message: 'Mã và họ tên là bắt buộc' });
    }

    worker.set(data);
    await worker.save();

    // Đổi tên → cập nhật tên người đeo trên bản đồ
    const device = await Device.findOne({ worker_id: worker._id });
    if (device) {
      realtimeService.invalidateDeviceCache(device.code);
      realtimeService.setWorkerInfo(device.code, worker.id, worker.full_name);
      alertService.emitDeviceUpdate(device.code);
    }

    await worker.populate({ path: 'device', select: 'code name' });
    res.json(worker);
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/workers/:id
 */
exports.delete = async (req, res, next) => {
  try {
    const worker = await findWorker(req.params.id);
    if (!worker) {
      return res.status(404).json({ message: 'Không tìm thấy công nhân' });
    }

    // Tự bỏ gán đai nếu đang đeo
    const device = await Device.findOne({ worker_id: worker._id });
    if (device) {
      device.worker_id = null;
      await device.save();
      realtimeService.invalidateDeviceCache(device.code);
      realtimeService.setWorkerInfo(device.code, null, null);
      alertService.emitDeviceUpdate(device.code);
    }

    // Lịch sử cảnh báo giữ nguyên (worker_id trỏ tới người đã xoá → web hiện "Đã xoá")
    await worker.deleteOne();
    res.json({ message: 'Đã xoá công nhân' });
  } catch (err) {
    next(err);
  }
};
