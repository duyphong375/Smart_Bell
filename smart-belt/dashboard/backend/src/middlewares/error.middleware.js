/**
 * Middleware xử lý lỗi chung
 */
const DUPLICATE_MESSAGES = {
  code: 'Mã đã tồn tại',
  username: 'Tên đăng nhập đã tồn tại',
  worker_id: 'Công nhân đã được gán đai khác',
};

const errorMiddleware = (err, req, res, next) => {
  console.error('❌ Error:', err.message);

  // Trùng khoá unique (MongoDB E11000)
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0];
    return res.status(400).json({ message: DUPLICATE_MESSAGES[field] || 'Dữ liệu bị trùng' });
  }

  // Lỗi kiểm tra dữ liệu của Mongoose
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map(e => e.message).join(', ');
    return res.status(400).json({ message: messages });
  }

  // id không đúng định dạng ObjectId
  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Giá trị ${err.path} không hợp lệ` });
  }

  // JSON body sai cú pháp
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Dữ liệu gửi lên không phải JSON hợp lệ' });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode === 500) console.error(err.stack);
  res.status(statusCode).json({
    message: statusCode === 500 ? 'Lỗi server nội bộ' : err.message,
  });
};

module.exports = errorMiddleware;
