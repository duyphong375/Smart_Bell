const { Schema, model } = require('mongoose');
const { toJSONOptions } = require('./plugins');

const workerSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true, maxlength: 20 },
  full_name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, default: null, trim: true, maxlength: 20 },
  team: { type: String, default: null, trim: true, maxlength: 100 },
  emergency_phone: { type: String, default: null, trim: true, maxlength: 20 },
}, {
  collection: 'workers',
  timestamps: true,
  toJSON: toJSONOptions,
  toObject: toJSONOptions,
});

// Worker 1 ---- 0..1 Device (đai đang đeo)
workerSchema.virtual('device', {
  ref: 'Device',
  localField: '_id',
  foreignField: 'worker_id',
  justOne: true,
});

module.exports = model('Worker', workerSchema);
