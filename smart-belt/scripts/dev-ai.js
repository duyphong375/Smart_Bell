// Chạy dịch vụ AI (ai/service) bằng Python trong ai/.venv, dùng được cả Windows lẫn Linux/macOS
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const aiDir = path.join(__dirname, '..', 'ai');
const python = process.platform === 'win32'
  ? path.join(aiDir, '.venv', 'Scripts', 'python.exe')
  : path.join(aiDir, '.venv', 'bin', 'python');

if (!fs.existsSync(python)) {
  // Không thoát: concurrently -k sẽ tắt luôn backend và web. Backend tự dùng ngưỡng 2.5 g khi thiếu AI.
  console.warn('Chưa cài dịch vụ AI (thiếu ai/.venv), bỏ qua. Cài Python 3.10+ rồi chạy: npm run setup:ai');
  console.warn('Trong lúc đó backend dùng ngưỡng 2.5 g thay cho mô hình (đặt AI_MOCK=true để khỏi báo lỗi kết nối).');
  setInterval(() => {}, 1 << 30);
  return;
}

const port = process.env.AI_PORT || '8000';
const child = spawn(python, ['-m', 'uvicorn', '--app-dir', 'service', 'app:app', '--port', port, '--reload'], {
  cwd: aiDir,
  stdio: 'inherit',
  env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
