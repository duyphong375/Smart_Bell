const { Schema, model } = require('mongoose');
const { toJSONOptions } = require('./plugins');

// Tự xoá bản ghi cũ (Atlas miễn phí chỉ có 512 MB): 2 giao thức × 1 bản / 5 s ≈ 35 000 bản / ngày / đai
const TTL_DAYS = Math.max(1, parseInt(process.env.TELEMETRY_TTL_DAYS, 10) || 7);

// Vectơ 3 trục, không cần _id riêng
const vec3 = new Schema({ x: Number, y: Number, z: Number }, { _id: false });

/**
 * Lịch sử dữ liệu cảm biến, ghi rõ đến qua giao thức nào:
 * - http: ESP32 POST /api/telemetry mỗi 5 s
 * - mqtt: backend tóm tắt 5 gói smartbelt/{code}/data (mỗi gói 1 s, 50 mẫu) thành 1 bản mỗi 5 s
 */
const telemetrySchema = new Schema({
  device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
  code: { type: String, required: true },
  source: { type: String, enum: ['http', 'mqtt'], required: true },
  // Giờ trên đai (NTP); null nếu đai chưa đồng bộ giờ
  device_ts: { type: Date, default: null },
  battery: { type: Number, default: null },
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  gps_sats: { type: Number, default: null },
  // Mẫu MPU6050 mới nhất: gia tốc (g), con quay (°/s)
  acc: { type: vec3, default: null },
  gyro: { type: vec3, default: null },
  // Độ lớn gia tốc lớn nhất trong khoảng 5 s
  peak_g: { type: Number, default: null },
  // Số mẫu cảm biến gom trong bản ghi này
  samples: { type: Number, default: null },
  // Chỉ có ở mqtt: xác suất ngã AI gần nhất
  fall_probability: { type: Number, default: null },
}, {
  collection: 'telemetry',
  timestamps: { createdAt: 'received_at', updatedAt: false },
  toJSON: toJSONOptions,
  toObject: toJSONOptions,
});

telemetrySchema.index({ code: 1, source: 1, received_at: -1 });
telemetrySchema.index({ received_at: 1 }, { expireAfterSeconds: TTL_DAYS * 86400 });

module.exports = model('Telemetry', telemetrySchema);
module.exports.TTL_DAYS = TTL_DAYS;
