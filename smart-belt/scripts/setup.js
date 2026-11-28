/**
 * Cài đặt nhanh khi clone project về máy mới. Tự chạy sau `npm install` ở thư mục gốc (postinstall),
 * chạy lại được bất cứ lúc nào bằng `npm run setup`.
 *   1. Kiểm tra Node.js
 *   2. Cài thư viện dashboard/backend + dashboard/frontend (npm ci theo package-lock)
 *   3. Tạo dashboard/backend/.env, dashboard/frontend/.env từ file mẫu nếu chưa có (JWT_SECRET sinh ngẫu nhiên)
 *   4. Tạo ai/.venv + cài thư viện dịch vụ AI (thiếu Python chỉ cảnh báo, không làm hỏng cài đặt)
 *   5. In những việc còn phải tự làm
 * Bỏ qua bước tự chạy sau npm install: đặt SMART_BELT_SKIP_SETUP=1
 */
const { execSync, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const isPostinstall = process.env.npm_lifecycle_event === 'postinstall';

if (isPostinstall && process.env.SMART_BELT_SKIP_SETUP === '1') {
  console.log('SMART_BELT_SKIP_SETUP=1: bỏ qua cài đặt tự động.');
  process.exit(0);
}

const title = (t) => console.log(`\n━━━ ${t} ━━━`);
const warnings = [];
const todo = [];

function run(cmd, cwd) {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, SMART_BELT_SKIP_SETUP: '1' } });
}

// ---------------------------------------------------------------- 1. Node.js
title('1/4 Kiểm tra Node.js');
const [major] = process.versions.node.split('.').map(Number);
if (major < 18) {
  console.error(`Node.js ${process.versions.node} quá cũ. Cần Node.js 18 trở lên (khuyên dùng 20 hoặc 22): https://nodejs.org`);
  process.exit(1);
}
console.log(`Node.js ${process.versions.node}, npm ${execSync('npm -v').toString().trim()}`);

// ---------------------------------------------------------------- 2. Thư viện backend + frontend
title('2/4 Cài thư viện dashboard/backend và dashboard/frontend');
for (const dir of ['dashboard/backend', 'dashboard/frontend']) {
  const cwd = path.join(ROOT, dir);
  const hasLock = fs.existsSync(path.join(cwd, 'package-lock.json'));
  console.log(`\n→ ${dir}`);
  try {
    run(hasLock ? 'npm ci --no-audit --no-fund' : 'npm install --no-audit --no-fund', cwd);
  } catch {
    // npm ci lỗi khi node_modules đang bị khoá (đang chạy npm run dev) hoặc lock lệch → thử npm install
    console.warn(`npm ci lỗi ở ${dir}, thử npm install...`);
    try {
      run('npm install --no-audit --no-fund', cwd);
    } catch {
      console.error(`\n❌ Không cài được thư viện cho ${dir}. Tắt npm run dev (nếu đang chạy) rồi chạy lại: npm run setup`);
      process.exit(1);
    }
  }
}

// ---------------------------------------------------------------- 3. File .env
title('3/4 Tạo file cấu hình .env');
function createEnv(dir, transform = (s) => s) {
  const example = path.join(ROOT, dir, '.env.example');
  const target = path.join(ROOT, dir, '.env');
  if (fs.existsSync(target)) {
    console.log(`${dir}/.env đã có, giữ nguyên`);
    return fs.readFileSync(target, 'utf8');
  }
  if (!fs.existsSync(example)) {
    warnings.push(`Không thấy ${dir}/.env.example`);
    return '';
  }
  const content = transform(fs.readFileSync(example, 'utf8'));
  fs.writeFileSync(target, content);
  console.log(`Đã tạo ${dir}/.env từ ${dir}/.env.example`);
  return content;
}

const backendEnv = createEnv('dashboard/backend', (s) =>
  s.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${crypto.randomBytes(32).toString('hex')}`));
createEnv('dashboard/frontend');

if (/<db_password>/.test(backendEnv)) {
  todo.push('Mở dashboard/backend/.env, thay <db_password> trong MONGODB_URI bằng mật khẩu MongoDB Atlas của nhóm.');
}
if (/^JWT_SECRET=change_me$/m.test(backendEnv)) {
  todo.push('Đổi JWT_SECRET trong dashboard/backend/.env thành một chuỗi ngẫu nhiên dài.');
}

// ---------------------------------------------------------------- 4. Dịch vụ AI
title('4/4 Cài dịch vụ AI (Python)');
const ai = spawnSync(process.execPath, [path.join(__dirname, 'setup-ai.js')], { stdio: 'inherit' });
if (ai.status !== 0) {
  warnings.push('Chưa cài được dịch vụ AI (xem hướng dẫn ở trên). npm run dev vẫn chạy backend + frontend; '
    + 'đặt AI_MOCK=true trong dashboard/backend/.env để tạm dùng ngưỡng 2.5 g. Cài Python xong chạy: npm run setup:ai');
}

// ---------------------------------------------------------------- Tổng kết
title('Xong');
todo.push(
  'Mở MongoDB Atlas → Network Access → thêm IP công khai của máy này (hoặc 0.0.0.0/0 khi demo).',
  'Chạy MQTT broker: docker compose up -d (hoặc cài Mosquitto, cổng 1883).',
  'Mở cổng 1883 (MQTT) và 4000 (backend HTTP) trên Windows Firewall để ESP32 kết nối được.',
  'Database trống? Chạy npm run seed (⚠ XOÁ toàn bộ dữ liệu cũ, chỉ dùng với database riêng).',
  'Chạy: npm run dev → web http://localhost:5173 (tài khoản mẫu admin / admin123 sau khi seed).',
);
if (warnings.length) {
  console.log('\n⚠ Cảnh báo:');
  warnings.forEach((w) => console.log(`  - ${w}`));
}
console.log('\nViệc còn lại:');
todo.forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
console.log('\nChi tiết: README.md\n');
