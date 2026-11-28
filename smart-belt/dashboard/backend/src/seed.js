/**
 * Seed dữ liệu mẫu: admin, 5 công nhân, 4 đai lưng (3 đai mẫu + đai thật BELT-XX0H65)
 * ⚠ XOÁ toàn bộ dữ liệu cũ trong database (users, workers, devices, alerts) trước khi tạo lại.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const database = require('./config/database');
const { User, Worker, Device, Alert } = require('./models');

async function seed() {
  try {
    await database.connect();
    console.log('✅ MongoDB connected');

    // Xoá dữ liệu cũ
    await Promise.all([
      User.deleteMany({}),
      Worker.deleteMany({}),
      Device.deleteMany({}),
      Alert.deleteMany({}),
    ]);
    console.log('✅ Đã xoá dữ liệu cũ');

    // Tạo admin
    const passwordHash = await bcrypt.hash('admin123', 10);
    await User.create({
      username: 'admin',
      password_hash: passwordHash,
      full_name: 'Quản lý công trường',
    });
    console.log('✅ Admin created: admin / admin123');

    // Tạo 5 công nhân
    const workers = await Worker.insertMany([
      { code: 'CN001', full_name: 'Nguyễn Văn An', phone: '0901234561', team: 'Tổ 1 - Xây dựng', emergency_phone: '0911234561' },
      { code: 'CN002', full_name: 'Trần Thị Bình', phone: '0901234562', team: 'Tổ 1 - Xây dựng', emergency_phone: '0911234562' },
      { code: 'CN003', full_name: 'Lê Hoàng Cường', phone: '0901234563', team: 'Tổ 2 - Điện', emergency_phone: '0911234563' },
      { code: 'CN004', full_name: 'Nguyễn Phước Bảo Minh', phone: '0901234564', team: '23DT2', emergency_phone: '0911234564' },
      { code: 'CN005', full_name: 'Hoàng Thị Em', phone: '0901234565', team: 'Tổ 3 - Sơn', emergency_phone: '0911234565' },
    ]);
    console.log('✅ 5 workers created');

    // Tạo 5 đai lưng (có sẵn BELT-000001 khớp firmware mặc định và BELT-XX0H65)
    await Device.insertMany([
      { code: 'BELT-000001', name: 'Đai thật #1 (ESP32 + MPU6050 + NEO-M10 + MAX98357A)', worker_id: workers[3]._id },
      { code: 'BELT-XX0H65', name: 'Đai thật #2 (ESP32 + MPU6050 + GPS)', worker_id: workers[2]._id },
      { code: 'BELT-001', name: 'Đai lưng #1', worker_id: workers[0]._id },
      { code: 'BELT-002', name: 'Đai lưng #2', worker_id: workers[1]._id },
      { code: 'BELT-003', name: 'Đai lưng #3' }, // chưa gán
    ]);
    console.log('✅ 5 devices created (BELT-000001 → Nguyễn Phước Bảo Minh, BELT-XX0H65 → Lê Hoàng Cường, 2 đai mẫu, 1 đai trống)');

    console.log('\n🎉 Seed hoàn tất!');
    console.log('Tài khoản: admin / admin123');
    await database.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('❌ Seed error:', err);
    process.exit(1);
  }
}

seed();
