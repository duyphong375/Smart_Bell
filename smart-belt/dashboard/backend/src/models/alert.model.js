const { Schema, model } = require('mongoose');
const { toJSONOptions } = require('./plugins');

const alertSchema = new Schema({
  device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
  // Người đeo lúc xảy ra (giữ lại kể cả khi đai đã đổi người)
  worker_id: { type: Schema.Types.ObjectId, ref: 'Worker', default: null },
  type: { type: String, enum: ['FALL', 'SOS'], required: true },
  status: { type: String, enum: ['PENDING', 'RESOLVED', 'CANCELLED'], default: 'PENDING' },
  probability: { type: Number, default: null },
  lat: { type: Number, default: null },
  lng: { type: Number, default: null },
  note: { type: String, default: null, maxlength: 255 },
  resolved_at: { type: Date, default: null },
}, {
  collection: 'alerts',
  // alerts chỉ có createdAt
  timestamps: { createdAt: true, updatedAt: false },
  toJSON: toJSONOptions,
  toObject: toJSONOptions,
});

alertSchema.index({ status: 1, createdAt: -1 });
alertSchema.index({ device_id: 1, status: 1 });

alertSchema.virtual('device', {
  ref: 'Device',
  localField: 'device_id',
  foreignField: '_id',
  justOne: true,
});

alertSchema.virtual('worker', {
  ref: 'Worker',
  localField: 'worker_id',
  foreignField: '_id',
  justOne: true,
});

module.exports = model('Alert', alertSchema);
