const router = require('express').Router();

const authRoutes = require('./auth.routes');
const workerRoutes = require('./worker.routes');
const deviceRoutes = require('./device.routes');
const alertRoutes = require('./alert.routes');
const dashboardRoutes = require('./dashboard.routes');
const telemetryRoutes = require('./telemetry.routes');

// Chế độ web đơn giản 1 thiết bị (BELT-000001), không yêu cầu đăng nhập
router.use('/auth', authRoutes);
router.use('/telemetry', telemetryRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/workers', workerRoutes);
router.use('/devices', deviceRoutes);
router.use('/alerts', alertRoutes);

module.exports = router;
