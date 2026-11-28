const router = require('express').Router();
const deviceKeyMiddleware = require('../middlewares/deviceKey.middleware');
const telemetryController = require('../controllers/telemetry.controller');

// ESP32 gửi mỗi 5 s (khoá thiết bị nếu có đặt DEVICE_API_KEY)
router.post('/', deviceKeyMiddleware, telemetryController.ingest);
// Web xem lịch sử (không yêu cầu token)
router.get('/', telemetryController.list);
router.get('/summary', telemetryController.summary);

module.exports = router;
