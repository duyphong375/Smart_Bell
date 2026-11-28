const mongoose = require('mongoose');

/**
 * Kết nối MongoDB (Atlas hoặc local)
 * MONGODB_URI lấy trong .env, MONGODB_DB là tên database (URI của Atlas không kèm tên database)
 */
async function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('Thiếu MONGODB_URI trong .env');
  }
  if (uri.includes('<db_password>')) {
    throw new Error('MONGODB_URI vẫn còn <db_password>, hãy thay bằng mật khẩu thật trong .env');
  }

  // Một số mạng/router không trả bản ghi SRV cho Node (lỗi querySrv ECONNREFUSED với mongodb+srv://)
  // → cho phép chỉ định DNS riêng, ví dụ DNS_SERVERS=8.8.8.8,1.1.1.1
  if (process.env.DNS_SERVERS) {
    require('dns').setServers(process.env.DNS_SERVERS.split(',').map((s) => s.trim()).filter(Boolean));
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    dbName: process.env.MONGODB_DB || 'smart_belt',
    serverSelectionTimeoutMS: 10000,
  });

  // Tạo index (unique mã công nhân, mã đai, 1 người 1 đai...) nếu chưa có
  await mongoose.connection.syncIndexes();
  return mongoose.connection;
}

async function disconnect() {
  await mongoose.disconnect();
}

module.exports = { connect, disconnect, mongoose };
