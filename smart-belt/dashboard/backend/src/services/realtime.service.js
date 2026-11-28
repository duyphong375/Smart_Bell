/**
 * Realtime Service
 * Quản lý trạng thái realtime trong RAM cho mỗi đai:
 * - Trạng thái: NORMAL / FALL_DETECTED / ALERT / OFFLINE
 * - Bộ đệm 150 mẫu (3 giây x 50 Hz)
 * - Vị trí, pin, thời gian cuối cùng
 */

const WINDOW_SIZE = 150; // 3 giây x 50 Hz
const SENSOR_HISTORY_MS = 10500;
const METRIC_HISTORY_MS = 60500;
const SAMPLE_MS = 20;
const OFFLINE_TIMEOUT = (parseInt(process.env.OFFLINE_TIMEOUT_SEC) || 10) * 1000;
const DEVICE_CACHE_TTL_MS = 30000;

// { "BELT-001": { state, buffer, battery, lat, lng, lastSeen, workerName, workerId, cancelTimer, lastDbUpdate } }
const deviceStates = new Map();

// Cache bản ghi Device + Worker trong RAM để tránh query MongoDB Atlas mỗi 1 giây trên MQTT
const deviceCache = new Map();

// Đai gửi MQTT nhưng CHƯA có trong database: { "BELT-XX0H65": { code, firstSeen, lastSeen, online, messages } }
// Dùng để web hiện "phát hiện đai mới" → bấm thêm ngay, thay vì bị bỏ qua âm thầm.
const unknownDevices = new Map();

/**
 * Khởi tạo hoặc lấy trạng thái thiết bị
 */
function getOrCreate(code) {
  if (!deviceStates.has(code)) {
    deviceStates.set(code, {
      state: 'OFFLINE',
      buffer: [],        // mảng các mẫu [ax,ay,az,gx,gy,gz]
      battery: null,
      lat: null,
      lng: null,
      lastSeen: null,
      workerName: null,
      workerId: null,
      cancelTimer: null,  // timeout 15s cho FALL_DETECTED → ALERT
      cancelDeadlineAt: null, // timestamp hết hạn 15s tự hủy để frontend đếm ngược đồng bộ
      pendingProbability: null, // xác suất AI lúc chuyển FALL_DETECTED
      lastDbUpdate: 0,    // throttle ghi battery/GPS xuống DB
      gpsAt: null,        // lúc nhận vị trí GPS gần nhất (ms)
      gpsSats: null,      // số vệ tinh đai đang thu được sóng
      savedLat: null,     // vị trí đã ghi xuống DB lần gần nhất
      savedLng: null,
      // Có cảnh báo PENDING trong DB: tách khỏi trạng thái kết nối để không bị
      // OFFLINE → NORMAL xoá mất (null = chưa kiểm tra DB từ lúc backend khởi động)
      hasPendingAlert: null,
      // Tăng mỗi lần CANCEL: kết quả AI của cửa sổ cũ về muộn sẽ bị bỏ
      generation: 0,
      // Đệm lịch sử ngắn hạn để client mới mở web thấy ngay đồ thị 10s / 60s
      recentSamples: [],
      recentMetrics: [],
      lastFallProbability: null,
      // Theo dõi thời điểm vào cảnh báo và số giây liên tiếp trục Z ổn định bình thường
      alarmEnteredAt: 0,
      stableZCount: 0,
    });
  }
  return deviceStates.get(code);
}

/**
 * Lưu lịch sử mẫu cảm biến (10s) và đỉnh gia tốc/AI (60s) trong RAM để đồng bộ tức thì cho tab mới mở
 */
function recordSensorSnapshot(code, samples, prediction) {
  const ds = getOrCreate(code);
  const valid = Array.isArray(samples) ? samples.filter(isValidSample) : [];
  if (valid.length === 0) return;

  const now = Date.now();
  let peakG = 0;
  for (const [ax, ay, az] of valid) {
    const svm = Math.sqrt(ax * ax + ay * ay + az * az);
    if (svm > peakG) peakG = svm;
  }

  const stamped = valid.map((v, i) => ({ t: now - (valid.length - 1 - i) * SAMPLE_MS, v }));
  ds.recentSamples = [...ds.recentSamples, ...stamped].filter((p) => now - p.t <= SENSOR_HISTORY_MS);

  if (prediction && Number.isFinite(Number(prediction.probability))) {
    const p = Number(prediction.probability);
    ds.lastFallProbability = prediction.label === 'FALL' ? p : 1 - p;
  }

  ds.recentMetrics = [
    ...ds.recentMetrics,
    { t: now, peakG, fallProbability: ds.lastFallProbability },
  ].filter((m) => now - m.t <= METRIC_HISTORY_MS);
}

function getAllSensorSnapshots() {
  const now = Date.now();
  const out = {};
  for (const [code, ds] of deviceStates) {
    const history = ds.recentSamples.filter((p) => now - p.t <= SENSOR_HISTORY_MS);
    const metricsHistory = ds.recentMetrics.filter((m) => now - m.t <= METRIC_HISTORY_MS);
    if (history.length === 0 && metricsHistory.length === 0) continue;
    const latest = history.length ? history[history.length - 1].v : null;
    const lastMetric = metricsHistory.length ? metricsHistory[metricsHistory.length - 1] : null;
    out[code] = {
      latest,
      history,
      metricsHistory,
      peakG: lastMetric ? lastMetric.peakG : 0,
      fallProbability: ds.lastFallProbability,
      at: lastMetric ? lastMetric.t : now,
    };
  }
  return out;
}

/**
 * Thêm samples vào buffer, trả về window đầy đủ nếu đủ 150 mẫu
 * @param {string} code
 * @param {number[][]} samples - 50 mẫu mỗi giây
 * @returns {number[][]|null} - window 150 mẫu hoặc null
 */
function addSamples(code, samples) {
  const ds = getOrCreate(code);
  // Chỉ nhận mẫu đúng dạng [ax, ay, az, gx, gy, gz] toàn số hữu hạn
  const valid = samples.filter(isValidSample);
  ds.buffer.push(...valid);
  ds.lastSeen = Date.now();

  // Đủ 150 mẫu → lấy cửa sổ MỚI NHẤT, giữ lại 100 mẫu cuối (bước trượt 1 giây, overlap 2 giây).
  // Lấy từ cuối để bộ đệm không phình ra nếu đai gửi nhiều hơn 50 mẫu/gói.
  if (ds.buffer.length >= WINDOW_SIZE) {
    const window = ds.buffer.slice(-WINDOW_SIZE);
    ds.buffer = window.slice(50);
    return window;
  }
  return null;
}

function isValidSample(s) {
  return Array.isArray(s) && s.length === 6 && s.every(Number.isFinite);
}

/**
 * Cập nhật thông tin GPS + pin
 */
function updateInfo(code, { battery, lat, lng, gpsAt, gpsSats }) {
  const ds = getOrCreate(code);
  if (battery !== undefined && battery !== null) ds.battery = battery;
  if (lat !== undefined && lat !== null) ds.lat = lat;
  if (lng !== undefined && lng !== null) ds.lng = lng;
  if (gpsAt !== undefined && gpsAt !== null) ds.gpsAt = gpsAt;
  if (gpsSats !== undefined) ds.gpsSats = gpsSats;
}

/**
 * Chọn vị trí mới hơn giữa RAM và DB theo thời điểm GPS.
 * RAM chỉ thắng khi là vị trí GPS từ đai MỚI HƠN bản đã ghi DB (chưa kịp ghi, tối đa ~10 s).
 * Hoà hoặc DB mới hơn → lấy DB: không che mất vị trí DB bị cập nhật từ ngoài
 * (sửa tay trên Atlas, backend khác cùng DB ghi vào).
 * @returns {{ lat: number|null, lng: number|null, gpsAt: number|null }}
 */
function pickPosition(ds, device) {
  const dbAt = device && device.last_gps_at ? new Date(device.last_gps_at).getTime() : null;
  const dbHas = device && device.last_lat != null && device.last_lng != null;
  const ramHas = ds && ds.lat !== null && ds.lng !== null;
  if (ramHas && (!dbHas || (ds.gpsAt && (dbAt === null || ds.gpsAt > dbAt)))) {
    return { lat: ds.lat, lng: ds.lng, gpsAt: ds.gpsAt };
  }
  if (dbHas) return { lat: Number(device.last_lat), lng: Number(device.last_lng), gpsAt: dbAt };
  return { lat: null, lng: null, gpsAt: null };
}

/**
 * Đồng bộ vị trí RAM theo DB khi DB mới hơn hoặc bằng (xem pickPosition)
 */
function syncPositionFromDb(code, device) {
  const ds = getOrCreate(code);
  const pos = pickPosition(ds, device);
  if (pos.lat === null || (pos.lat === ds.lat && pos.lng === ds.lng && pos.gpsAt === ds.gpsAt)) return false;
  ds.lat = pos.lat;
  ds.lng = pos.lng;
  ds.gpsAt = pos.gpsAt;
  ds.savedLat = pos.lat;
  ds.savedLng = pos.lng;
  return true;
}

/**
 * Cập nhật trạng thái
 */
function setState(code, state) {
  const ds = getOrCreate(code);
  ds.state = state;
}

/**
 * Cập nhật thông tin worker
 */
function setWorkerInfo(code, workerId, workerName) {
  const ds = getOrCreate(code);
  ds.workerId = workerId;
  ds.workerName = workerName;
}

/**
 * Lấy trạng thái hiện tại
 */
function getState(code) {
  return deviceStates.get(code) || null;
}

/**
 * Lấy tất cả thiết bị đang active
 */
function getAllStates() {
  const result = {};
  for (const [code, ds] of deviceStates) {
    result[code] = {
      state: ds.state,
      battery: ds.battery,
      lat: ds.lat,
      lng: ds.lng,
      lastSeen: ds.lastSeen,
      gpsAt: ds.gpsAt,
      gpsSats: ds.gpsSats,
      workerName: ds.workerName,
      workerId: ds.workerId,
      cancelDeadlineAt: ds.cancelDeadlineAt || null,
    };
  }
  return result;
}

/**
 * Xoá hẳn trạng thái RAM của 1 đai (khi xoá đai khỏi DB)
 */
function removeDevice(code) {
  const ds = deviceStates.get(code);
  if (ds && ds.cancelTimer) clearTimeout(ds.cancelTimer);
  deviceStates.delete(code);
  deviceCache.delete(code);
}

/**
 * Đổi mã đai: chuyển trạng thái RAM sang mã mới
 */
function renameDevice(oldCode, newCode) {
  if (oldCode === newCode) return;
  // Đai thật vẫn publish bằng mã cũ cho tới khi nạp lại firmware → trạng thái cũ không còn đúng
  removeDevice(oldCode);
  deviceCache.delete(newCode);
  unknownDevices.delete(newCode);
}

function getCachedDevice(code) {
  const entry = deviceCache.get(code);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > DEVICE_CACHE_TTL_MS) {
    deviceCache.delete(code);
    return null;
  }
  return entry.device;
}

function setCachedDevice(code, device) {
  deviceCache.set(code, { device, cachedAt: Date.now() });
}

function invalidateDeviceCache(code) {
  if (code) deviceCache.delete(code);
}

/**
 * Ghi nhận đai chưa đăng ký
 * @returns {boolean} true nếu là lần đầu thấy mã này (để log / báo web)
 */
function recordUnknown(code, topicType, payload) {
  const now = Date.now();
  let u = unknownDevices.get(code);
  const isNew = !u;
  if (!u) {
    u = { code, firstSeen: now, lastSeen: now, online: true, messages: 0 };
    unknownDevices.set(code, u);
  }
  u.lastSeen = now;
  u.messages++;
  if (topicType === 'status' && payload && typeof payload.online === 'boolean') {
    u.online = payload.online;
  } else if (topicType === 'data') {
    u.online = true;
  }
  return isNew;
}

/**
 * Danh sách đai chưa đăng ký, bỏ những mã im lặng quá 10 phút
 */
function getUnknownDevices() {
  const now = Date.now();
  const result = [];
  for (const [code, u] of unknownDevices) {
    if (now - u.lastSeen > 10 * 60 * 1000) {
      unknownDevices.delete(code);
      continue;
    }
    result.push({
      ...u,
      online: u.online && now - u.lastSeen <= OFFLINE_TIMEOUT,
    });
  }
  return result.sort((a, b) => b.lastSeen - a.lastSeen);
}

function forgetUnknown(code) {
  unknownDevices.delete(code);
}

/**
 * Đặt online
 */
function setOnline(code) {
  const ds = getOrCreate(code);
  if (ds.state === 'OFFLINE') {
    // Kết nối lại khi cảnh báo chưa xử lý → ALERT; còn đang đếm ngược 15s → FALL_DETECTED
    if (ds.hasPendingAlert) ds.state = 'ALERT';
    else if (ds.cancelTimer) ds.state = 'FALL_DETECTED';
    else ds.state = 'NORMAL';
  }
  ds.lastSeen = Date.now();
}

/**
 * Đặt offline
 */
function setOffline(code) {
  const ds = getOrCreate(code);
  // Không xoá cancelTimer: đai mất kết nối ngay sau cú ngã thì không ai hủy được nữa,
  // timer 15s vẫn phải chạy để nâng lên ALERT.
  ds.state = 'OFFLINE';
  ds.buffer = [];
}

/**
 * Lưu cancel timer (timeout 15s)
 */
function setCancelTimer(code, timer) {
  const ds = getOrCreate(code);
  ds.cancelTimer = timer;
}

/**
 * Xóa cancel timer
 */
function clearCancelTimer(code) {
  const ds = getOrCreate(code);
  if (ds.cancelTimer) {
    clearTimeout(ds.cancelTimer);
    ds.cancelTimer = null;
  }
  ds.cancelDeadlineAt = null;
}

/**
 * Kiểm tra thiết bị offline (không nhận data > OFFLINE_TIMEOUT)
 * Gọi định kỳ mỗi 5 giây
 */
function checkOfflineDevices(callback) {
  const now = Date.now();
  for (const [code, ds] of deviceStates) {
    if (ds.state !== 'OFFLINE' && ds.lastSeen && (now - ds.lastSeen) > OFFLINE_TIMEOUT) {
      setOffline(code);
      if (callback) callback(code, ds);
    }
  }
}

module.exports = {
  getOrCreate,
  addSamples,
  updateInfo,
  pickPosition,
  syncPositionFromDb,
  setState,
  setWorkerInfo,
  getState,
  getAllStates,
  removeDevice,
  renameDevice,
  recordUnknown,
  getUnknownDevices,
  forgetUnknown,
  setOnline,
  setOffline,
  setCancelTimer,
  clearCancelTimer,
  checkOfflineDevices,
  recordSensorSnapshot,
  getAllSensorSnapshots,
  getCachedDevice,
  setCachedDevice,
  invalidateDeviceCache,
  WINDOW_SIZE,
};
