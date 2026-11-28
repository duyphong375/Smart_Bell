/**
 * Cấu hình JSON chung cho mọi model:
 * - trả `id` (chuỗi) thay cho `_id`, bỏ `__v`
 * - giữ virtual populate (worker, device) trong JSON
 */
const toJSONOptions = {
  virtuals: true,
  versionKey: false,
  transform(doc, ret) {
    ret.id = ret._id ? ret._id.toString() : ret.id;
    delete ret._id;
    return ret;
  },
};

module.exports = { toJSONOptions };
