/**
 * Lưu lịch sử cảm biến vào collection telemetry, ghi rõ giao thức (http / mqtt).
 * - HTTP: mỗi gói POST của ESP32 (5 s / lần) thành 1 bản ghi.
 * - MQTT: gói data đến mỗi giây (50 mẫu) → gom 5 giây thành 1 bản ghi, để hai giao thức cùng nhịp 5 s
 *   và không lưu 50 mẫu / giây (quá nặng cho Atlas miễn phí).
 */
const { Telemetry } = require('../models');

// Đai gửi 1 gói / giây → 5 gói = 5 giây = 1 bản ghi. Mất gói thì vẫn lưu khi quá 10 s
const MQTT_PACKETS_PER_RECORD = 5;
const MQTT_MAX_SPAN_MS = 10000;

// Gom dữ liệu MQTT theo từng đai giữa 2 lần lưu
const mqttAgg = new Map();
let io = null;

function init(_io) {
  io = _io;
}

const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function vec(arr, offset) {
  if (!Array.isArray(arr)) return null;
  const [x, y, z] = [finite(arr[offset]), finite(arr[offset + 1]), finite(arr[offset + 2])];
  return x === null || y === null || z === null ? null : { x, y, z };
}

function validGps(gps) {
  if (!gps || !Number.isFinite(gps.lat) || !Number.isFinite(gps.lng)) return null;
  if (gps.lat === 0 && gps.lng === 0) return null;
  if (Math.abs(gps.lat) > 90 || Math.abs(gps.lng) > 180) return null;
  return gps;
}

/** ts của đai: chỉ nhận khi đã đồng bộ NTP (sau năm 2020) */
function deviceTime(ts) {
  return Number.isFinite(ts) && ts > 1577836800000 ? new Date(ts) : null;
}

async function save(doc) {
  const record = await Telemetry.create(doc);
  if (io) io.emit('telemetry:new', record.toJSON());
  return record;
}

/**
 * Gói POST /api/telemetry:
 * { code, ts, battery, gps:{lat,lng}|null, gpsSats, acc:[ax,ay,az], gyro:[gx,gy,gz], peakG, samples }
 */
function fromHttp(device, body) {
  const gps = validGps(body.gps);
  const battery = finite(body.battery);
  return {
    device_id: device._id,
    code: device.code,
    source: 'http',
    device_ts: deviceTime(body.ts),
    battery: battery === null ? null : Math.max(0, Math.min(100, Math.round(battery))),
    lat: gps ? gps.lat : null,
    lng: gps ? gps.lng : null,
    gps_sats: finite(body.gpsSats),
    acc: vec(body.acc, 0),
    gyro: vec(body.gyro, 0),
    peak_g: finite(body.peakG),
    samples: finite(body.samples),
  };
}

/**
 * Lưu 1 bản ghi tóm tắt MQTT từ các gói đã gom
 */
async function flushMqtt(device, agg) {
  try {
    return await save({
      device_id: device._id,
      code: device.code,
      source: 'mqtt',
      device_ts: deviceTime(agg.ts),
      battery: agg.battery ?? null,
      lat: agg.gps ? agg.gps.lat : null,
      lng: agg.gps ? agg.gps.lng : null,
      gps_sats: agg.gpsSats,
      acc: vec(agg.latest, 0),
      gyro: vec(agg.latest, 3),
      peak_g: agg.count ? Number(agg.peak.toFixed(3)) : null,
      samples: agg.count,
      fall_probability: agg.fallProbability === undefined ? null : Number(agg.fallProbability.toFixed(4)),
    });
  } catch (err) {
    console.error(`❌ Lưu telemetry MQTT ${device.code} lỗi:`, err.message);
    return null;
  }
}

/**
 * Gọi mỗi gói MQTT data (1 s). Đã gom đủ 5 gói thì lưu trước, rồi bắt đầu khoảng mới từ gói này
 * → mỗi bản ghi đúng 5 gói (250 mẫu), không phụ thuộc gói đến sớm hay muộn vài chục ms.
 */
async function recordMqtt(device, { ts, battery, gps, gpsSats, samples, prediction }) {
  const code = device.code;
  let saved = null;
  let agg = mqttAgg.get(code);
  if (agg && (agg.packets >= MQTT_PACKETS_PER_RECORD || Date.now() - agg.since >= MQTT_MAX_SPAN_MS)) {
    mqttAgg.delete(code);
    saved = await flushMqtt(device, agg);
    agg = null;
  }
  if (!agg) {
    agg = { deviceId: device._id, since: Date.now(), peak: 0, count: 0, packets: 0 };
    mqttAgg.set(code, agg);
  }

  const valid = Array.isArray(samples) ? samples.filter((s) => Array.isArray(s) && s.length === 6 && s.every(Number.isFinite)) : [];
  for (const [ax, ay, az] of valid) {
    const g = Math.sqrt(ax * ax + ay * ay + az * az);
    if (g > agg.peak) agg.peak = g;
  }
  agg.count += valid.length;
  agg.packets += 1;
  if (valid.length) agg.latest = valid[valid.length - 1];
  if (battery !== null && battery !== undefined) agg.battery = battery;
  const g = validGps(gps);
  if (g) agg.gps = g;
  agg.gpsSats = finite(gpsSats);
  agg.ts = ts;
  if (prediction) agg.fallProbability = prediction.label === 'FALL' ? prediction.probability : 1 - prediction.probability;
  return saved;
}

async function saveHttp(device, body) {
  return save(fromHttp(device, body));
}

/**
 * Xả các cụm MQTT < 5 gói đã quá thời hạn MQTT_MAX_SPAN_MS khi đai ngừng gửi giữa chừng
 */
async function flushStaleMqtt() {
  const now = Date.now();
  const stale = [];
  for (const [code, agg] of mqttAgg) {
    if (agg.packets > 0 && now - agg.since >= MQTT_MAX_SPAN_MS) {
      stale.push([code, agg]);
    }
  }
  for (const [code, agg] of stale) {
    if (mqttAgg.get(code) !== agg) continue;
    mqttAgg.delete(code);
    await flushMqtt({ _id: agg.deviceId, code }, agg);
  }
}

module.exports = { init, saveHttp, recordMqtt, flushStaleMqtt };
