/**
 * Xác thực thiết bị gửi HTTP (ESP32 không có tài khoản người dùng):
 * header X-Device-Key phải trùng DEVICE_API_KEY trong .env. Chưa đặt DEVICE_API_KEY → cho qua (chỉ dùng khi demo mạng nội bộ).
 */
const deviceKeyMiddleware = (req, res, next) => {
  const expected = process.env.DEVICE_API_KEY;
  if (!expected) return next();
  if (req.headers['x-device-key'] !== expected) {
    return res.status(401).json({ message: 'Sai khoá thiết bị (X-Device-Key)' });
  }
  next();
};

module.exports = deviceKeyMiddleware;
