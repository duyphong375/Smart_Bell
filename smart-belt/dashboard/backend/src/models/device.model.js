const { Schema, model } = require('mongoose');
const { toJSONOptions } = require('./plugins');

const deviceSchema = new Schema({
  // Trùng {code} trong topic MQTT: BELT-001, BELT-XX0H65
  code: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 20 },
  name: { type: String, default: null, trim: true, maxlength: 100 },
  // Công nhân đang đeo (null = chưa gán)
  worker_id: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
  battery: { type: Number, default: null },
  last_lat: { type: Number, default: null },
  last_lng: { type: Number, default: null },
  last_seen_at: { type: Date, default: null },
  // Lúc nhận vị trí GPS gần nhất (khác last_seen_at: đai vẫn online trong nhà nhưng mất GPS)
  last_gps_at: { type: Date, default: null },
}, {
  collection: 'devices',
  timestamps: true,
  toJSON: toJSONOptions,
  toObject: toJSONOptions,
});

// 1 người chỉ đeo 1 đai: unique chỉ áp dụng khi worker_id có giá trị (nhiều đai chưa gán vẫn hợp lệ)
deviceSchema.index(
  { worker_id: 1 },
  { unique: true, partialFilterExpression: { worker_id: { $type: 'objectId' } } }
);

deviceSchema.virtual('worker', {
  ref: 'Worker',
  localField: 'worker_id',
  foreignField: '_id',
  justOne: true,
});

module.exports = model('Device', deviceSchema);
