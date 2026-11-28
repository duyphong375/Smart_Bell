/**
 * Smart Belt Backend - Server chính
 * Express + Socket.IO + MQTT
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');
const http = require('http');
const cors = require('cors');
const database = require('./config/database');
const routes = require('./routes');
const errorMiddleware = require('./middlewares/error.middleware');
const socketSetup = require('./socket/socket');
const mqttSetup = require('./mqtt/mqtt');
const aiService = require('./services/ai.service');
const realtimeService = require('./services/realtime.service');
const { Device, Worker } = require('./models');

const PRIMARY_DEVICE_CODE = 'BELT-000001';

const app = express();
const server = http.createServer(app);

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' })); // samples data có thể lớn
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    console.log(`${req.method} ${req.path}`);
  }
  next();
});

// Routes
app.use('/api', routes);

// Health check
app.get('/health', async (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now(), ai: await aiService.healthCheck() });
});

// Error handling
app.use(errorMiddleware);

// Start server
const PORT = process.env.PORT || 4000;

async function connectDatabaseWithRetry() {
  for (;;) {
    try {
      await database.connect();
      console.log(`✅ MongoDB connected (db: ${process.env.MONGODB_DB || 'smart_belt'})`);
      return;
    } catch (err) {
      if (/Thiếu MONGODB_URI|vẫn còn <db_password>/i.test(err.message)) {
        throw err;
      }
      console.error(`⚠ Kết nối MongoDB thất bại (${err.message}), thử lại sau 5 giây...`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

/**
 * Đảm bảo luôn có sẵn đai mặc định BELT-000001 và 1 người đeo trong database
 */
async function ensurePrimaryDevice() {
  let device = await Device.findOne({ code: PRIMARY_DEVICE_CODE }).populate('worker');
  if (!device) {
    device = await Device.create({
      code: PRIMARY_DEVICE_CODE,
      name: 'Đai thông minh Smart Belt',
    });
  }

  if (!device.worker_id) {
    let worker = await Worker.findOne().sort({ createdAt: 1 });
    if (!worker) {
      worker = await Worker.create({
        code: 'CN001',
        full_name: 'Nguyễn Phước Bảo Minh',
        team: '23DT2',
      });
    }
    const occupied = await Device.findOne({ worker_id: worker._id });
    if (!occupied) {
      device.worker_id = worker._id;
      await device.save();
    }
    await device.populate('worker');
  }

  if (device.worker) {
    realtimeService.setWorkerInfo(device.code, device.worker.id, device.worker.full_name);
  }
}

async function start() {
  try {
    // Kết nối MongoDB (tự động thử lại nếu mạng chưa sẵn sàng)
    await connectDatabaseWithRetry();
    await ensurePrimaryDevice();

    // Khởi tạo Socket.IO
    const io = socketSetup.init(server);
    app.set('io', io);
    console.log('✅ Socket.IO initialized');

    // Khởi tạo MQTT
    mqttSetup.init(io);
    console.log('✅ MQTT initializing...');

    // Lắng nghe
    server.listen(PORT, () => {
      console.log(`\n🚀 Smart Belt Backend running on port ${PORT}`);
      console.log(`   API: http://localhost:${PORT}/api`);
      console.log(`   Health: http://localhost:${PORT}/health`);
      console.log(`   MQTT: ${process.env.MQTT_URL || 'mqtt://localhost:1883'}`);
      console.log(`   HTTP telemetry: POST http://<IP máy này>:${PORT}/api/telemetry${process.env.DEVICE_API_KEY ? ' (có khoá thiết bị)' : ' (⚠ chưa đặt DEVICE_API_KEY: không kiểm tra khoá)'}`);
      console.log('');
      logAiMode();
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  }
}

/**
 * In rõ đang phát hiện ngã bằng gì: mock chỉ so ngưỡng 2.5 g (lắc mạnh là báo), mô hình AI thì không
 */
async function logAiMode() {
  const ai = await aiService.healthCheck();
  if (ai.mock) {
    console.log('⚠ AI_MOCK=true: phát hiện ngã bằng NGƯỠNG 2.5 g, không dùng mô hình (lắc mạnh cũng báo ngã).');
    console.log('   Dùng mô hình thật: chạy ai/service rồi đặt AI_MOCK=false trong dashboard/backend/.env');
  } else if (ai.status === 'ok') {
    console.log(`🧠 AI: mô hình ${ai.model} tại ${process.env.AI_URL || 'http://localhost:8000'} (DEVICE_UP=${ai.device_up})`);
  } else {
    console.log(`⚠ AI chưa sẵn sàng tại ${process.env.AI_URL || 'http://localhost:8000'}: tạm dùng ngưỡng 2.5 g tới khi dịch vụ lên`);
  }
}

start();
