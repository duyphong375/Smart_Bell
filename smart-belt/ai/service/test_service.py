"""
Kiểm tra dịch vụ AI:
1. Phép quay trục đúng (det = +1, đưa trục lên của đai về trục lên của SisFall).
2. Mô phỏng đai lắp như thật (DEVICE_UP=+z, xoay ngang ngẫu nhiên): cửa sổ test SisFall
   đổi sang trục chip rồi đi qua /predict phải cho kết quả như lúc đánh giá mô hình.
Chạy: .venv/Scripts/python service/test_service.py   (từ thư mục ai/)
"""
import os
import sys
from pathlib import Path

import numpy as np

os.environ.setdefault('DEVICE_UP', '+z')
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app as svc  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

TEST_SUBJECTS = {'SA19', 'SA20', 'SA21', 'SA22', 'SA23', 'SE11', 'SE12', 'SE13', 'SE14', 'SE15'}


def yaw(theta):
    c, s = np.cos(theta), np.sin(theta)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=np.float32)


def main():
    R = svc.R
    assert abs(np.linalg.det(R) - 1) < 1e-5, 'không phải phép quay đúng'
    assert np.allclose(R @ svc.DEVICE_UP, svc.MODEL_UP, atol=1e-5)
    print('Phép quay: det=%.3f, đai %s → SisFall %s' % (np.linalg.det(R), svc.DEVICE_UP_SPEC, svc.MODEL_UP.tolist()))

    d = np.load(Path(__file__).resolve().parent.parent / 'data' / 'windows.npz')
    mask = np.array([s in TEST_SUBJECTS for s in d['subject']])
    X, y = d['X'][mask], d['y'][mask]
    rng = np.random.default_rng(1)
    idx = np.concatenate([rng.choice(np.where(y == 1)[0], 600, replace=False), rng.choice(np.where(y == 0)[0], 2000, replace=False)])
    X, y = X[idx], y[idx]

    # SisFall → trục chip của đai: quay ngang ngẫu nhiên rồi quay ngược R
    dev = np.empty_like(X)
    for i in range(len(X)):
        M = R.T @ yaw(rng.uniform(0, 2 * np.pi))
        dev[i, :, :3] = X[i, :, :3] @ M.T
        dev[i, :, 3:] = X[i, :, 3:] @ M.T
    standing = dev[y == 0][:, :, :3].mean((0, 1))
    print('Trung bình gia tốc giả lập (trục chip): x=%+.2f y=%+.2f z=%+.2f  (z ≈ +1 như đai thật)' % tuple(standing))

    p = np.concatenate([svc.fall_probability(dev[i:i + 512]) for i in range(0, len(dev), 512)])
    for thr in (0.5, 0.8):
        pred = p >= thr
        sens = (pred & (y == 1)).sum() / (y == 1).sum()
        spec = (~pred & (y == 0)).sum() / (y == 0).sum()
        print(f'ngưỡng {thr}: độ nhạy {sens:.3f}, độ đặc hiệu {spec:.3f}')

    client = TestClient(svc.app)
    assert client.get('/health').json()['status'] == 'ok'
    fall = client.post('/predict', json={'window': dev[np.argmax(p)].tolist()}).json()
    calm = client.post('/predict', json={'window': dev[np.argmin(p)].tolist()}).json()
    bad = client.post('/predict', json={'window': [[0, 0, 1, 0, 0, 0]] * 20})
    print('HTTP /predict ngã:', fall, '| bình thường:', calm, '| thiếu mẫu:', bad.status_code)
    assert fall['label'] == 'FALL' and calm['label'] == 'ADL' and bad.status_code == 422
    print('OK')


if __name__ == '__main__':
    main()
