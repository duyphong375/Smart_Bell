"""
Dịch vụ AI phát hiện té ngã (docs/02 §5): FastAPI + ONNX Runtime.

POST /predict  { "window": [[ax, ay, az, gx, gy, gz] x 150] }   (g, °/s, 50 Hz, trục CHIP như firmware gửi)
          →    { "label": "FALL"|"ADL", "probability": 0..1, "fall_probability": 0..1 }
               probability = độ tin cậy của label (backend so với FALL_THRESHOLD khi label = FALL)
GET  /health

Hướng lắp: mô hình dùng hệ trục SisFall (Y hướng xuống đất) và không phụ thuộc hướng xoay trên mặt phẳng ngang.
Chỉ cần khai báo trục nào của đai chĩa LÊN TRỜI khi công nhân đứng thẳng: DEVICE_UP=+z (mặc định), -y, 0,0.98,-0.1, ...
"""
import json
import os
from pathlib import Path

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MODEL_DIR = Path(os.environ.get('MODEL_DIR', Path(__file__).resolve().parent.parent / 'models'))
META = json.loads((MODEL_DIR / 'model_meta.json').read_text(encoding='utf-8'))
WIN = META['window_samples']
SESSION = ort.InferenceSession(str(MODEL_DIR / META['model']), providers=['CPUExecutionProvider'])

AXES = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}


def parse_up(spec):
    """'+z' / '-y' / 'z' hoặc vectơ '0.02,-0.1,0.99' (trung bình gia tốc lúc đứng thẳng) → vectơ đơn vị."""
    s = spec.strip().lower()
    if ',' in s:
        v = np.array([float(t) for t in s.split(',')], dtype=np.float64)
    else:
        sign = -1.0 if s.startswith('-') else 1.0
        v = sign * np.array(AXES[s.lstrip('+-')], dtype=np.float64)
    n = np.linalg.norm(v)
    if v.shape != (3,) or n < 1e-6:
        raise ValueError(f'DEVICE_UP không hợp lệ: {spec}')
    return v / n


def rotation_between(a, b):
    """Ma trận quay đúng (det = +1) đưa vectơ đơn vị a về b (Rodrigues)."""
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if c < -1 + 1e-9:  # ngược chiều: quay 180° quanh một trục vuông góc bất kỳ
        axis = np.cross(a, [1.0, 0, 0])
        if np.linalg.norm(axis) < 1e-6:
            axis = np.cross(a, [0, 1.0, 0])
        axis /= np.linalg.norm(axis)
        return 2 * np.outer(axis, axis) - np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


DEVICE_UP_SPEC = os.environ.get('DEVICE_UP', '+z')
DEVICE_UP = parse_up(DEVICE_UP_SPEC)
MODEL_UP = np.array(META['frame']['up'], dtype=np.float64)
R = rotation_between(DEVICE_UP, MODEL_UP).astype(np.float32)


def to_model_frame(window):
    """(N,150,6) trục chip → hệ SisFall. Phép quay đúng nên gia tốc và vận tốc góc biến đổi như nhau."""
    acc = window[..., :3] @ R.T
    gyr = window[..., 3:] @ R.T
    return np.concatenate([acc, gyr], axis=-1).astype(np.float32)


def fall_probability(windows):
    return SESSION.run(None, {'window': to_model_frame(windows)})[0]


class PredictRequest(BaseModel):
    window: list[list[float]]


app = FastAPI(title='Smart Belt AI', version='1.0')


@app.get('/health')
def health():
    return {
        'status': 'ok',
        'mock': False,
        'model': META['model'],
        'window_samples': WIN,
        'sample_rate_hz': META['sample_rate_hz'],
        'device_up': DEVICE_UP_SPEC,
        'recommended_threshold': META['recommended_threshold'],
    }


@app.post('/predict')
def predict(req: PredictRequest):
    w = np.asarray(req.window, dtype=np.float32)
    if w.ndim != 2 or w.shape[1] != 6:
        raise HTTPException(422, 'window phải có dạng [[ax, ay, az, gx, gy, gz], ...]')
    if w.shape[0] < WIN:
        raise HTTPException(422, f'window cần {WIN} mẫu, nhận {w.shape[0]}')
    if not np.isfinite(w).all():
        raise HTTPException(422, 'window chứa giá trị không hợp lệ')
    p = float(fall_probability(w[-WIN:][None])[0])
    label = 'FALL' if p >= 0.5 else 'ADL'
    return {'label': label, 'probability': round(p if label == 'FALL' else 1 - p, 4), 'fall_probability': round(p, 4)}
