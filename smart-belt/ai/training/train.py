"""
Train 1D-CNN phát hiện té ngã trên SisFall (docs/01 §5), xuất ONNX + model_meta.json.

- Chia train / val / test THEO NGƯỜI (docs/01 §4.4), không chia ngẫu nhiên cửa sổ.
- Hệ trục đầu vào = hệ SisFall: X sang phải, Y hướng XUỐNG đất, Z ra trước bụng (đo từ dữ liệu).
- Tăng cường để mô hình không phụ thuộc cách lắp đai trên mặt phẳng ngang:
  xoay ngẫu nhiên quanh trục đứng (0..360°), lật gương trái/phải, nghiêng lệch lắp đặt ±12°,
  đổi biên độ ±6%, nhiễu và lệch 0 con quay nhỏ. Dịch vụ AI chỉ cần biết trục nào của đai hướng lên.
"""
import argparse
import json
import math
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

VAL_SUBJECTS = {'SA16', 'SA17', 'SA18', 'SE08', 'SE09', 'SE10'}
TEST_SUBJECTS = {'SA19', 'SA20', 'SA21', 'SA22', 'SA23', 'SE11', 'SE12', 'SE13', 'SE14', 'SE15'}
FS = 50
WIN = 150


# ---------------------------------------------------------------- mô hình
class FallCNN(nn.Module):
    """Đầu vào (B, 150, 6) [ax, ay, az (g), gx, gy, gz (°/s)] hệ SisFall → xác suất FALL (B,)."""

    def __init__(self, mean, std):
        super().__init__()
        self.register_buffer('mean', torch.tensor(mean, dtype=torch.float32))
        self.register_buffer('std', torch.tensor(std, dtype=torch.float32))
        c = 8
        self.net = nn.Sequential(
            nn.Conv1d(c, 32, 7, padding=3), nn.BatchNorm1d(32), nn.ReLU(), nn.MaxPool1d(2),
            nn.Conv1d(32, 64, 5, padding=2), nn.BatchNorm1d(64), nn.ReLU(), nn.MaxPool1d(2),
            nn.Conv1d(64, 64, 5, padding=2), nn.BatchNorm1d(64), nn.ReLU(),
            nn.Conv1d(64, 96, 3, padding=1), nn.BatchNorm1d(96), nn.ReLU(),
        )
        self.head = nn.Sequential(nn.Dropout(0.3), nn.Linear(96 * 2, 48), nn.ReLU(), nn.Linear(48, 1))

    def features(self, x):
        # Thêm |a| và |ω|: không đổi khi xoay cảm biến
        acc_mag = torch.sqrt((x[:, :, :3] ** 2).sum(-1, keepdim=True))
        gyr_mag = torch.sqrt((x[:, :, 3:] ** 2).sum(-1, keepdim=True))
        x = torch.cat([x, acc_mag, gyr_mag], dim=-1)
        x = (x - self.mean) / self.std
        return x.transpose(1, 2)

    def forward(self, x):
        h = self.net(self.features(x))
        h = torch.cat([h.mean(-1), h.amax(-1)], dim=1)
        return torch.sigmoid(self.head(h)).squeeze(-1)


# ---------------------------------------------------------------- tăng cường
def rot_y(theta):
    c, s = torch.cos(theta), torch.sin(theta)
    z, o = torch.zeros_like(c), torch.ones_like(c)
    return torch.stack([torch.stack([c, z, s], -1), torch.stack([z, o, z], -1), torch.stack([-s, z, c], -1)], -2)


def rot_axis(axis, theta):
    """Ma trận quay Rodrigues theo lô: axis (B,3) đơn vị, theta (B,)."""
    k = axis
    K = torch.zeros(len(k), 3, 3)
    K[:, 0, 1], K[:, 0, 2] = -k[:, 2], k[:, 1]
    K[:, 1, 0], K[:, 1, 2] = k[:, 2], -k[:, 0]
    K[:, 2, 0], K[:, 2, 1] = -k[:, 1], k[:, 0]
    I = torch.eye(3).expand(len(k), 3, 3)
    s, c = torch.sin(theta)[:, None, None], torch.cos(theta)[:, None, None]
    return I + s * K + (1 - c) * (K @ K)


def augment(x):
    b = x.shape[0]
    acc, gyr = x[:, :, :3], x[:, :, 3:]
    # Xoay quanh trục đứng + nghiêng lắp đặt nhỏ (phép quay: gia tốc và con quay biến đổi như nhau)
    R = rot_y(torch.rand(b) * 2 * math.pi)
    tilt_axis = F.normalize(torch.randn(b, 3) * torch.tensor([1.0, 0.0, 1.0]), dim=1)
    R = rot_axis(tilt_axis, torch.randn(b).clamp(-2, 2) * math.radians(6)) @ R
    acc = acc @ R.transpose(1, 2)
    gyr = gyr @ R.transpose(1, 2)
    # Lật gương trái/phải: x → −x; vận tốc góc là giả vectơ nên đổi dấu y, z
    m = torch.rand(b) < 0.5
    acc[m, :, 0] *= -1
    gyr[m, :, 1] *= -1
    gyr[m, :, 2] *= -1
    # Biên độ, nhiễu, lệch 0 con quay
    acc = acc * (1 + 0.06 * (2 * torch.rand(b, 1, 1) - 1)) + 0.01 * torch.randn_like(acc)
    gyr = gyr * (1 + 0.06 * (2 * torch.rand(b, 1, 1) - 1)) + 0.5 * torch.randn_like(gyr) + 1.5 * torch.randn(b, 1, 3)
    # Dịch thời gian nhỏ (cuộn ±5 mẫu)
    out = torch.cat([acc, gyr], -1)
    shift = int(torch.randint(-5, 6, (1,)))
    return torch.roll(out, shift, dims=1)


# ---------------------------------------------------------------- đánh giá
def evaluate(model, X, y, bs=1024):
    model.eval()
    probs = []
    with torch.no_grad():
        for i in range(0, len(X), bs):
            probs.append(model(torch.from_numpy(X[i:i + bs])))
    return torch.cat(probs).numpy()


def metrics(p, y, thr):
    pred = p >= thr
    tp = int((pred & (y == 1)).sum()); fn = int((~pred & (y == 1)).sum())
    tn = int((~pred & (y == 0)).sum()); fp = int((pred & (y == 0)).sum())
    sens = tp / max(tp + fn, 1); spec = tn / max(tn + fp, 1)
    # Mỗi cửa sổ ADL đại diện 1 s (backend trượt 1 s) → báo nhầm / giờ
    fa_per_hour = fp / max((y == 0).sum(), 1) * 3600
    return {'threshold': thr, 'sensitivity': round(sens, 4), 'specificity': round(spec, 4),
            'tp': tp, 'fn': fn, 'tn': tn, 'fp': fp, 'false_alarms_per_hour': round(fa_per_hour, 2)}


def event_recall(p, y, groups, thr):
    """Tỉ lệ file té ngã có ít nhất 1 cửa sổ vượt ngưỡng (cách backend thực sự báo)."""
    hit = {}
    for pi, yi, g in zip(p, y, groups):
        if yi == 1:
            hit[g] = hit.get(g, False) or pi >= thr
    return round(sum(hit.values()) / max(len(hit), 1), 4), len(hit)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default='../data/windows.npz')
    ap.add_argument('--out', default='../models')
    ap.add_argument('--epochs', type=int, default=30)
    ap.add_argument('--seed', type=int, default=7)
    args = ap.parse_args()
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    torch.set_num_threads(max(1, torch.get_num_threads()))

    d = np.load(args.data)
    X, y, subj, act = d['X'], d['y'], d['subject'], d['activity']
    tr = np.array([s not in VAL_SUBJECTS | TEST_SUBJECTS for s in subj])
    va = np.array([s in VAL_SUBJECTS for s in subj])
    te = np.array([s in TEST_SUBJECTS for s in subj])
    print(f'train {tr.sum()} (fall {y[tr].sum()}), val {va.sum()} (fall {y[va].sum()}), test {te.sum()} (fall {y[te].sum()})')

    # Thống kê chuẩn hoá trên tập train đã tăng cường (kênh ngang đối xứng sau khi xoay)
    with torch.no_grad():
        sample = augment(torch.from_numpy(X[tr][np.random.choice(tr.sum(), 8000, replace=False)]))
        a = torch.sqrt((sample[:, :, :3] ** 2).sum(-1, keepdim=True))
        g = torch.sqrt((sample[:, :, 3:] ** 2).sum(-1, keepdim=True))
        full = torch.cat([sample, a, g], -1).reshape(-1, 8)
        mean, std = full.mean(0).numpy(), full.std(0).numpy()

    model = FallCNN(mean, std)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-3)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-3, total_steps=args.epochs * math.ceil(tr.sum() / 256))
    pos_weight = float((y[tr] == 0).sum() / (y[tr] == 1).sum())

    Xtr, ytr = torch.from_numpy(X[tr]), torch.from_numpy(y[tr]).float()
    best, best_state = -1, None
    for epoch in range(1, args.epochs + 1):
        model.train()
        perm = torch.randperm(len(Xtr))
        total = 0.0
        for i in range(0, len(perm), 256):
            idx = perm[i:i + 256]
            xb, yb = augment(Xtr[idx].clone()), ytr[idx]
            p = model(xb).clamp(1e-6, 1 - 1e-6)
            w = torch.where(yb == 1, torch.tensor(pos_weight), torch.tensor(1.0))
            loss = F.binary_cross_entropy(p, yb, weight=w)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
            total += float(loss) * len(idx)
        pv = evaluate(model, X[va], y[va])
        m = metrics(pv, y[va], 0.5)
        score = (m['sensitivity'] + m['specificity']) / 2
        print(f'epoch {epoch:2d} loss {total / len(perm):.4f}  val sens {m["sensitivity"]:.3f} spec {m["specificity"]:.3f}')
        if score > best:
            best, best_state = score, {k: v.clone() for k, v in model.state_dict().items()}

    model.load_state_dict(best_state)
    model.eval()

    # Chọn ngưỡng trên tập val: cao nhất mà vẫn giữ độ nhạy cửa sổ ≥ 95%
    pv = evaluate(model, X[va], y[va])
    grid = np.round(np.arange(0.3, 0.96, 0.05), 2)
    ok = [t for t in grid if metrics(pv, y[va], t)['sensitivity'] >= 0.95]
    thr = float(max(ok)) if ok else 0.5

    groups = np.array([f'{s}_{a}' for s, a in zip(subj, act)])  # nhóm gần đúng theo người + hoạt động
    pt = evaluate(model, X[te], y[te])
    report = {
        'recommended_threshold': thr,
        'test_subjects': sorted(TEST_SUBJECTS),
        'test': {str(t): metrics(pt, y[te], t) for t in (0.5, thr, 0.8)},
        'test_fall_event_recall': {str(t): event_recall(pt, y[te], groups[te], t)[0] for t in (0.5, thr, 0.8)},
    }
    # Báo nhầm theo từng loại hoạt động ở ngưỡng khuyến nghị
    fp_by_act = {}
    for a in sorted(set(act[te])):
        mask = (act[te] == a) & (y[te] == 0)
        if mask.any():
            fp_by_act[a] = round(float((pt[mask] >= thr).mean()), 3)
    report['test_adl_false_positive_rate_by_activity'] = fp_by_act
    print(json.dumps(report, indent=2, ensure_ascii=False))

    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        model, torch.zeros(1, WIN, 6), out / 'fall_cnn.onnx',
        input_names=['window'], output_names=['fall_probability'],
        dynamic_axes={'window': {0: 'batch'}, 'fall_probability': {0: 'batch'}}, opset_version=17, dynamo=False,
    )
    meta = {
        'model': 'fall_cnn.onnx',
        'task': 'binary FALL vs ADL',
        'dataset': 'SisFall (Sucerquia et al., 2017), CC BY 4.0',
        'sample_rate_hz': FS,
        'window_samples': WIN,
        'channels': ['ax', 'ay', 'az', 'gx', 'gy', 'gz'],
        'units': {'acc': 'g', 'gyro': 'deg/s'},
        'frame': {'description': 'SisFall: +X right, +Y down (toward ground), +Z forward (out of belly)', 'up': [0, -1, 0]},
        'yaw_invariant': True,
        'normalization': {'mean': mean.tolist(), 'std': std.tolist(), 'note': 'baked into the ONNX graph'},
        'recommended_threshold': thr,
        'evaluation': report,
    }
    (out / 'model_meta.json').write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding='utf-8')
    print('Đã xuất', out / 'fall_cnn.onnx')


if __name__ == '__main__':
    main()
