// Tạo ai/.venv và cài thư viện cho dịch vụ AI
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const aiDir = path.join(__dirname, '..', 'ai');
const win = process.platform === 'win32';
const venvPython = path.join(aiDir, '.venv', win ? 'Scripts/python.exe' : 'bin/python');

const isStoreStub = (p) => /[\\/]Microsoft[\\/]WindowsApps[\\/]/i.test(p);

/**
 * Các ứng viên Python theo thứ tự ưu tiên. Trên Windows, lối tắt Microsoft Store (WindowsApps\python.exe)
 * thường đứng đầu PATH dù đã cài Python thật → không gọi theo tên "python" mà lấy đường dẫn đầy đủ
 * từ `where`, bỏ qua WindowsApps, cộng thêm các thư mục cài đặt quen thuộc.
 */
function candidates() {
  const list = [];
  if (process.env.PYTHON) list.push([process.env.PYTHON, []]);
  if (!win) return [...list, ['python3', []], ['python', []]];

  for (const name of ['python', 'python3']) {
    const r = spawnSync('where', [name], { encoding: 'utf8' });
    if (r.status === 0) {
      for (const p of r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        if (!isStoreStub(p)) list.push([p, []]);
      }
    }
  }
  const local = process.env.LOCALAPPDATA || '';
  list.push([path.join(local, 'Python', 'bin', 'python.exe'), []]);          // Python Install Manager
  for (const base of [path.join(local, 'Programs', 'Python'), 'C:\\Program Files', 'C:\\Python']) {
    try {
      for (const d of fs.readdirSync(base).filter((n) => /^Python3\d+$/i.test(n)).sort().reverse()) {
        list.push([path.join(base, d, 'python.exe'), []]);
      }
    } catch {
      // thư mục không tồn tại
    }
  }
  list.push(['py', ['-3']]);
  return list;
}

/** Python 3.10+ chạy được thật (không phải lối tắt Store) */
function findPython() {
  const seen = new Set();
  for (const [cmd, pre] of candidates()) {
    const key = `${cmd} ${pre.join(' ')}`.toLowerCase();
    if (seen.has(key) || isStoreStub(cmd)) continue;
    seen.add(key);
    if (path.isAbsolute(cmd) && !fs.existsSync(cmd)) continue;
    const r = spawnSync(cmd, [...pre, '-c', 'import sys; print(sys.version_info[0], sys.version_info[1]); print(sys.executable)'], { encoding: 'utf8' });
    if (r.status !== 0 || !r.stdout) continue;
    const [ver, executable = ''] = r.stdout.trim().split(/\r?\n/);
    const [major, minor] = ver.split(' ').map(Number);
    if (isStoreStub(executable)) continue;
    if (major === 3 && minor >= 10) return { cmd, pre, version: `${major}.${minor}`, executable: executable.trim() };
  }
  return null;
}

if (!fs.existsSync(venvPython)) {
  const py = findPython();
  if (!py) {
    console.error(`
Không tìm thấy Python 3.10 trở lên trên máy này.
  1. Tải Python 3.11 tại https://www.python.org/downloads/windows/
  2. Khi cài, TICK "Add python.exe to PATH" (ô ở cuối màn hình đầu tiên).
  3. Mở terminal mới rồi chạy lại: npm run setup:ai
     (đã cài mà vẫn báo lỗi: set PYTHON=C:\đường\dẫn\python.exe rồi chạy lại)

Chưa cài Python vẫn dùng được: npm run dev chạy backend + frontend, backend dùng ngưỡng 2.5 g thay cho mô hình AI.
`);
    process.exit(1);
  }
  console.log(`Dùng Python ${py.version}: ${py.executable || py.cmd}`);
  const r = spawnSync(py.cmd, [...py.pre, '-m', 'venv', '.venv'], { cwd: aiDir, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}

execSync(`"${venvPython}" -m pip install --upgrade pip`, { cwd: aiDir, stdio: 'inherit' });
execSync(`"${venvPython}" -m pip install -r requirements.txt`, { cwd: aiDir, stdio: 'inherit' });
console.log('\nĐã cài xong dịch vụ AI. Chạy: npm run dev');
