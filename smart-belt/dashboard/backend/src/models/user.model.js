const { Schema, model } = require('mongoose');
const { toJSONOptions } = require('./plugins');

const userSchema = new Schema({
  username: { type: String, required: true, unique: true, trim: true, maxlength: 50 },
  password_hash: { type: String, required: true },
  full_name: { type: String, required: true, trim: true, maxlength: 100 },
}, {
  collection: 'users',
  timestamps: true,
  toJSON: {
    ...toJSONOptions,
    transform(doc, ret) {
      toJSONOptions.transform(doc, ret);
      delete ret.password_hash;
      return ret;
    },
  },
});

module.exports = model('User', userSchema);
