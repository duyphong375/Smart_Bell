"""
Phân tích hành vi mô hình (số liệu cho docs/03_ai_mo_hinh_va_tien_xu_ly.md).

1. Mô phỏng luồng như backend: 50 Hz, cửa sổ 150 mẫu trượt mỗi 1 s, trục chip với DEVICE_UP=+z.
   Mỗi kịch bản chạy N lần với nhiễu ngẫu nhiên khác nhau; báo tỉ lệ lần có cửa sổ vượt 0.8
   và thời điểm vượt so với mốc sự kiện (bắt đầu lắc, dừng lắc, va chạm).
2. Bỏ từng đặc điểm khỏi cú ngã SisFall thật để xem mô hình dựa vào đâu.

Chạy từ ai/: .venv/Scripts/python training/analyze_behavior.py
"""
import os
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

os.environ.setdefault('DEVICE_UP', '+z')
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'service'))
import app as svc  # noqa: E402

FS, WIN, THR, N = 50, 150, 0.8, 30
UP, SIDE = (0, 0, 1), (1, 0, 0)
LP8 = butter(2, 8, fs=FS, output='sos')


def still(rng, sec, up=UP):
    n = int(sec * FS)
    acc = np.tile(np.array(up, np.float32), (n, 1)) + rng.normal(0, 0.01, (n, 3))
    return np.hstack([acc, rng.normal(0, 0.5, (n, 3))])


def hand_shake(rng, sec, g=3.0, dps=400):
    """Cầm mạch lắc bằng tay: chuyển động giật cục, không đều (nhiễu lọc thấp 8 Hz)."""
    n = int(sec * FS)
    a = sosfilt(LP8, rng.normal(0, 1, (n, 3)), axis=0)
    a = a / a.std() * g / 2.2
    a[:, 2] += 1
    w = sosfilt(LP8, rng.normal(0, 1, (n, 3)), axis=0)
    return np.hstack([a, w / w.std() * dps / 2.2])


def jolt(rng, g):
    """Cú khựng / va chạm ngắn 3 mẫu (60 ms)."""
    d = rng.normal(0, 0.15, 3) + [0.5, 0.3, 0.8]
    d /= np.linalg.norm(d)
    return np.array([np.r_[d * g, rng.normal(0, 250, 3)],
                     np.r_[d * g * 0.45, rng.normal(0, 100, 3)],
                     np.r_[[0.2, 0.1, 1.2], rng.normal(0, 20, 3)]])


def fall(rng, peak, after=SIDE):
    """Ngã có mô hình vật lý: mất thăng bằng (xoay 0.5 s) → rơi 0.3 s → va chạm 0.1 s → nảy → nằm."""
    n = 25
    t = np.linspace(0, 1, n)[:, None]
    v = (1 - t) * np.array(UP) + t * np.array([0.5, 0, 0.85])
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    lose = np.hstack([v * 1.1, np.tile([0, 150, 0], (n, 1)) + rng.normal(0, 20, (n, 3))])
    ff = np.hstack([rng.normal(0, 0.1, (15, 3)) + [0, 0, 0.25], np.tile([30, 250, 20], (15, 1)) + rng.normal(0, 30, (15, 3))])
    imp = np.array([[.4, .1, .7], [.7, .2, .9], [.9, .3, .6], [.6, .2, .4], [.4, .1, .3]]) * peak
    imp = np.hstack([imp, rng.normal(0, 200, (5, 3))])
    bounce = np.hstack([np.array(after) + rng.normal(0, 0.4, (10, 3)), rng.normal(0, 60, (10, 3))])
    return np.vstack([lose, ff, imp, bounce]), len(lose) + len(ff) + 2      # vị trí đỉnh


def lie_down(rng, sec=1.5):
    n = int(sec * FS)
    t = np.linspace(0, 1, n)[:, None]
    v = (1 - t) * np.array(UP) + t * np.array(SIDE)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    return np.hstack([v, np.tile([0, 90 / sec, 0], (n, 1)) + rng.normal(0, 3, (n, 3))])


def build(rng, name):
    """Trả (chuỗi, {mốc: giây})"""
    parts, marks = [], {}
    t = lambda: sum(len(p) for p in parts) / FS  # noqa: E731
    if name == 'still':
        parts.append(still(rng, 10))
    elif name == 'shake_forever':
        parts.append(still(rng, 3)); marks['bắt đầu lắc'] = t(); parts.append(hand_shake(rng, 9))
    elif name in ('shake_rest', 'shake_rest_soft', 'shake_jolt_rest', 'shake_jolt_keep'):
        g = 1.0 if name == 'shake_rest_soft' else 3.0
        parts.append(still(rng, 3)); marks['bắt đầu lắc'] = t()
        parts.append(hand_shake(rng, 3, g=g, dps=400 * g / 3))
        marks['dừng lắc'] = t()
        if 'jolt' in name:
            parts.append(jolt(rng, 5.0))
        parts.append(still(rng, 6) if name != 'shake_jolt_keep' else hand_shake(rng, 6))
    elif name in ('fall5', 'fall3', 'fall5_up', 'fall5_move'):
        parts.append(still(rng, 3))
        f, k = fall(rng, 3.0 if name == 'fall3' else 5.0)
        marks['va chạm'] = t() + k / FS
        parts.append(f)
        if name == 'fall5_up':
            parts.append(lie_down(rng, 0.5)[::-1]); parts.append(still(rng, 5))
        elif name == 'fall5_move':
            parts.append(hand_shake(rng, 5, g=1.2, dps=150))
        else:
            parts.append(still(rng, 5, SIDE))
    elif name == 'lie_slow':
        parts.append(still(rng, 3)); marks['bắt đầu nằm'] = t(); parts.append(lie_down(rng)); parts.append(still(rng, 5, SIDE))
    return np.vstack(parts).astype(np.float32), marks


def stream_probs(stream):
    """Như backend: đủ 150 mẫu mới chạy, sau đó mỗi 50 mẫu (1 s) chạy 1 lần. Trả [(giây kết thúc cửa sổ, p)]"""
    ends = list(range(WIN, len(stream) + 1, FS))
    batch = np.stack([stream[e - WIN:e] for e in ends])
    return list(zip([e / FS for e in ends], svc.fall_probability(batch)))


SCENARIOS = [
    ('still', 'Đứng yên'),
    ('shake_forever', 'Lắc mạnh (±3 g) liên tục, không dừng'),
    ('shake_rest_soft', 'Lắc nhẹ (±1 g) 3 s rồi để yên'),
    ('shake_rest', 'Lắc mạnh 3 s rồi để yên (dừng êm)'),
    ('shake_jolt_rest', 'Lắc mạnh 3 s, khựng/đập 5 g, rồi để yên'),
    ('shake_jolt_keep', 'Lắc mạnh, khựng 5 g, rồi lắc tiếp'),
    ('lie_slow', 'Nằm xuống chậm, không va chạm'),
    ('fall3', 'Ngã (rơi + va chạm 3 g), nằm yên'),
    ('fall5', 'Ngã (rơi + va chạm 5 g), nằm yên'),
    ('fall5_up', 'Ngã 5 g rồi đứng dậy ngay'),
    ('fall5_move', 'Ngã 5 g rồi vẫn cử động nhẹ'),
]


def simulate():
    print(f'=== Mô phỏng luồng như backend, mỗi kịch bản {N} lần (DEVICE_UP=+z, ngưỡng {THR}) ===')
    print(f'{"Kịch bản":44s} | vượt ngưỡng | P lớn nhất (trung vị) | thời điểm vượt so với mốc')
    for key, label in SCENARIOS:
        hits, pmax, delays = 0, [], []
        for seed in range(N):
            rng = np.random.default_rng(seed)
            s, marks = build(rng, key)
            probs = stream_probs(s)
            pmax.append(max(p for _, p in probs))
            first = next((te for te, p in probs if p >= THR), None)
            if first is not None:
                hits += 1
                delays.append({m: round(first - v, 1) for m, v in marks.items()})
        when = ''
        if delays:
            for m in delays[0]:
                vals = [d[m] for d in delays]
                when += f'{m}: {np.median(vals):+.1f} s (từ {min(vals):+.1f} đến {max(vals):+.1f})  '
        print(f'{label:44s} | {hits:2d}/{N}       | {np.median(pmax):.2f}                  | {when}')


def ablation():
    print('\n=== Bỏ từng đặc điểm khỏi cú ngã SisFall thật (5 người test SA19–SA23) ===')
    d = np.load(Path(__file__).resolve().parent.parent / 'data' / 'windows.npz')
    test = {'SA19', 'SA20', 'SA21', 'SA22', 'SA23'}
    mask = (d['y'] == 1) & np.array([s in test for s in d['subject']])
    X = d['X'][mask].copy()
    R = svc.R
    rng = np.random.default_rng(0)

    def rate(Xm):   # hệ SisFall → trục chip rồi qua dịch vụ như dữ liệu thật
        dev = np.concatenate([Xm[..., :3] @ R, Xm[..., 3:] @ R], -1).astype(np.float32)
        p = np.concatenate([svc.fall_probability(dev[i:i + 512]) for i in range(0, len(dev), 512)])
        return (p >= THR).mean()

    peak = np.linalg.norm(X[:, :, :3], axis=2).argmax(1)
    print(f'{len(X)} cửa sổ ngã. Nguyên bản: {rate(X):.1%} vượt ngưỡng')

    Xa = X.copy()
    for i, k in enumerate(peak):
        s = slice(max(0, k - 15), k + 15)
        m = np.linalg.norm(Xa[i, s, :3], axis=1, keepdims=True)
        Xa[i, s, :3] *= np.minimum(1, 1.3 / np.maximum(m, 1e-6))
        Xa[i, s, 3:] *= 0.3
    print(f'a) Bỏ va chạm (nén |a| quanh đỉnh ±0.3 s về ≤ 1.3 g): {rate(Xa):.1%}')

    Xb = X.copy()
    for i, k in enumerate(peak):
        s0 = min(WIN, k + 15); n = WIN - s0
        Xb[i, s0:, :3] = np.array([0, -1, 0]) + rng.normal(0, 0.01, (n, 3))
        Xb[i, s0:, 3:] = rng.normal(0, 0.5, (n, 3))
    print(f'b) Bỏ tư thế nằm (sau va chạm 0.3 s cho đứng thẳng yên): {rate(Xb):.1%}')

    Xc = X.copy()
    for i, k in enumerate(peak):
        s0 = min(WIN, k + 15); n = WIN - s0
        if n:
            sh = hand_shake(rng, n / FS + 0.1)[:n]
            Xc[i, s0:, :3] = sh[:, :3] @ R.T      # trục chip → hệ SisFall
            Xc[i, s0:, 3:] = sh[:, 3:] @ R.T
    print(f'c) Sau va chạm vẫn chuyển động mạnh ±3 g (không yên): {rate(Xc):.1%}')


if __name__ == '__main__':
    simulate()
    ablation()
