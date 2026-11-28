const { Alert, Device, Worker } = require('../models');
const alertService = require('../services/alert.service');

const STATUSES = ['PENDING', 'RESOLVED', 'CANCELLED'];
const TYPES = ['FALL', 'SOS'];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDateBoundary(raw, endOfDay = false) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`
    : trimmed;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * GET /api/alerts?status=PENDING&type=FALL&from=2026-11-01&to=2026-11-28&q=An&limit=100
 * Danh sách cảnh báo (mới nhất trước)
 */
exports.getAll = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) {
      if (!STATUSES.includes(req.query.status)) {
        return res.status(400).json({ message: 'status phải là PENDING, RESOLVED hoặc CANCELLED' });
      }
      filter.status = req.query.status;
    }

    if (req.query.type) {
      if (!TYPES.includes(req.query.type)) {
        return res.status(400).json({ message: 'type phải là FALL hoặc SOS' });
      }
      filter.type = req.query.type;
    }

    if (typeof req.query.code === 'string' && req.query.code.trim()) {
      const dev = await Device.findOne({ code: req.query.code.trim().toUpperCase() }).select('_id');
      if (!dev) return res.json([]);
      filter.device_id = dev._id;
    }

    const fromDate = parseDateBoundary(req.query.from, false);
    const toDate = parseDateBoundary(req.query.to, true);
    if (fromDate || toDate) {
      filter.createdAt = {};
      if (fromDate) filter.createdAt.$gte = fromDate;
      if (toDate) filter.createdAt.$lte = toDate;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) {
      const regex = new RegExp(escapeRegex(q), 'i');
      const [matchedWorkers, matchedDevices] = await Promise.all([
        Worker.find({ $or: [{ full_name: regex }, { code: regex }, { team: regex }] }).select('_id'),
        Device.find({ code: regex }).select('_id'),
      ]);
      const workerIds = matchedWorkers.map((w) => w._id);
      const deviceIds = matchedDevices.map((d) => d._id);
      filter.$or = [{ note: regex }];
      if (workerIds.length > 0) filter.$or.push({ worker_id: { $in: workerIds } });
      if (deviceIds.length > 0) filter.$or.push({ device_id: { $in: deviceIds } });
    }

    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 500) : 100;

    const alerts = await Alert.find(filter)
      .populate(alertService.ALERT_POPULATE)
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json(alerts);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/alerts/stats?days=7
 * Thống kê tổng hợp cảnh báo theo trạng thái, loại, ngày và tổ đội
 */
exports.getStats = async (req, res, next) => {
  try {
    const parsedDays = Number.parseInt(req.query.days, 10);
    const days = Number.isFinite(parsedDays) ? Math.min(Math.max(parsedDays, 1), 30) : 7;

    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));

    const baseFilter = {};
    if (typeof req.query.code === 'string' && req.query.code.trim()) {
      const dev = await Device.findOne({ code: req.query.code.trim().toUpperCase() }).select('_id');
      if (!dev) {
        return res.json({
          total: 0,
          days,
          byStatus: { PENDING: 0, RESOLVED: 0, CANCELLED: 0 },
          byType: { FALL: 0, SOS: 0 },
          daily: [],
          byTeam: [],
        });
      }
      baseFilter.device_id = dev._id;
    }

    const [allAlerts, recentAlerts] = await Promise.all([
      Alert.find(baseFilter).select('type status worker_id createdAt').populate({ path: 'worker', select: 'team' }),
      Alert.find({ ...baseFilter, createdAt: { $gte: since } }).select('type status createdAt'),
    ]);

    const byStatus = { PENDING: 0, RESOLVED: 0, CANCELLED: 0 };
    const byType = { FALL: 0, SOS: 0 };
    const teamMap = new Map();

    for (const a of allAlerts) {
      if (byStatus[a.status] !== undefined) byStatus[a.status]++;
      if (byType[a.type] !== undefined) byType[a.type]++;

      const team = (a.worker && a.worker.team) || 'Chưa xếp tổ';
      const entry = teamMap.get(team) || { team, total: 0, FALL: 0, SOS: 0, PENDING: 0 };
      entry.total++;
      if (a.type === 'FALL' || a.type === 'SOS') entry[a.type]++;
      if (a.status === 'PENDING') entry.PENDING++;
      teamMap.set(team, entry);
    }

    const dayBuckets = new Map();
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setDate(since.getDate() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      dayBuckets.set(key, { date: key, total: 0, FALL: 0, SOS: 0, RESOLVED: 0, CANCELLED: 0 });
    }

    for (const a of recentAlerts) {
      const d = new Date(a.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = dayBuckets.get(key);
      if (!bucket) continue;
      bucket.total++;
      if (a.type === 'FALL' || a.type === 'SOS') bucket[a.type]++;
      if (a.status === 'RESOLVED' || a.status === 'CANCELLED') bucket[a.status]++;
    }

    const byTeam = [...teamMap.values()].sort((a, b) => b.total - a.total);

    res.json({
      total: allAlerts.length,
      days,
      byStatus,
      byType,
      daily: [...dayBuckets.values()],
      byTeam,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/alerts/:id/resolve
 * { note } đánh dấu đã xử lý → gửi RESOLVED xuống đai
 */
exports.resolve = async (req, res, next) => {
  try {
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 255) : null;
    const alert = await alertService.resolveAlert(req.params.id, note);
    res.json(alert);
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/alerts/:id
 * Xoá 1 cảnh báo
 */
exports.remove = async (req, res, next) => {
  try {
    const result = await alertService.deleteAlert(req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/alerts?code=BELT-000001&status=RESOLVED|CANCELLED
 * Xoá lịch sử cảnh báo đã xử lý / tự hủy
 */
exports.clearHistory = async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (status && !['RESOLVED', 'CANCELLED'].includes(status)) {
      return res.status(400).json({ message: 'Chỉ được xoá hàng loạt trạng thái RESOLVED hoặc CANCELLED' });
    }
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const result = await alertService.clearAlertHistory({ code, status: status || undefined });
    res.json(result);
  } catch (err) {
    next(err);
  }
};
