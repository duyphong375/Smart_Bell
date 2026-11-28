"""
Chuẩn bị dữ liệu SisFall cho mô hình phát hiện té ngã (docs/01 §4).

Tái hiện cách đai lấy mẫu: MPU6050 lọc DLPF ~44 Hz, ESP32 đọc 1 mẫu / 20 ms (50 Hz, không lấy trung bình)
→ SisFall 200 Hz được lọc thấp 44 Hz rồi lấy 1 trong 4 mẫu (lệch pha ngẫu nhiên 0..3).

Nhãn cửa sổ 3 s = 150 mẫu:
- FALL: cửa sổ chứa đỉnh va chạm của file Fxx, đỉnh nằm ở 0.75..2.25 s tính từ đầu cửa sổ
  (lúc chạy thật backend trượt cửa sổ từng 1 s nên luôn có một cửa sổ đặt đỉnh trong khoảng 1..2 s).
- ADL: cửa sổ trượt 1 s trên file Dxx (file 100 s chỉ lấy tối đa 24 cửa sổ),
  cộng phần đi bộ trước khi ngã của file Fxx (kết thúc sớm hơn đỉnh ≥ 1 s): mẫu âm khó.
- Phần nằm yên sau khi ngã bỏ qua: không phải té ngã đang xảy ra, cũng không phải sinh hoạt bình thường.

Đầu ra: data/windows.npz  X (N,150,6) float32 hệ trục SisFall, y (N,), subject (N,), activity (N,)
"""
import argparse

import numpy as np
from scipy.signal import butter, sosfilt

from sisfall import FS_SISFALL, list_files, load_file

FS = 50
WIN = 150
DECIM = FS_SISFALL // FS
FALL_OFFSETS_S = np.arange(0.75, 2.26, 0.25)   # vị trí đỉnh trong cửa sổ
ADL_MAX_WINDOWS = 24

# Bộ lọc tương đương DLPF 44 Hz của MPU6050 (lọc nhân quả như phần cứng)
SOS = butter(2, 44, fs=FS_SISFALL, output='sos')


def to_device_rate(x200, phase):
    y = sosfilt(SOS, x200, axis=0)
    return y[phase::DECIM].astype(np.float32)


def fall_windows(x50):
    mag = np.linalg.norm(x50[:, :3], axis=1)
    peak = int(np.argmax(mag))
    out = []
    for off in FALL_OFFSETS_S:
        start = peak - int(round(off * FS))
        if 0 <= start and start + WIN <= len(x50):
            out.append(x50[start:start + WIN])
    # Mẫu âm khó: đoạn trước khi ngã (đi bộ, đứng, ngồi)
    pre = []
    last_start = peak - FS - WIN            # kết thúc sớm hơn đỉnh ≥ 1 s
    for start in range(0, last_start + 1, FS):
        pre.append(x50[start:start + WIN])
    return out, pre


def adl_windows(x50, rng):
    starts = list(range(0, len(x50) - WIN + 1, FS))
    if len(starts) > ADL_MAX_WINDOWS:
        starts = sorted(rng.choice(starts, ADL_MAX_WINDOWS, replace=False))
    return [x50[s:s + WIN] for s in starts]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default='../data/SisFall_dataset')
    ap.add_argument('--out', default='../data/windows.npz')
    ap.add_argument('--seed', type=int, default=7)
    args = ap.parse_args()

    rng = np.random.default_rng(args.seed)
    X, y, subj, act = [], [], [], []
    files = list_files(args.root)
    for i, (path, activity, subject, _trial) in enumerate(files):
        x50 = to_device_rate(load_file(path), int(rng.integers(0, DECIM)))
        if activity.startswith('F'):
            falls, pre = fall_windows(x50)
            for w in falls:
                X.append(w); y.append(1); subj.append(subject); act.append(activity)
            for w in pre:
                X.append(w); y.append(0); subj.append(subject); act.append(activity + '_pre')
        else:
            for w in adl_windows(x50, rng):
                X.append(w); y.append(0); subj.append(subject); act.append(activity)
        if (i + 1) % 500 == 0:
            print(f'{i + 1}/{len(files)} file')

    X = np.stack(X).astype(np.float32)
    y = np.array(y, dtype=np.int64)
    np.savez_compressed(args.out, X=X, y=y, subject=np.array(subj), activity=np.array(act))
    print(f'Đã lưu {args.out}: {len(y)} cửa sổ, FALL={int(y.sum())}, ADL={int((y == 0).sum())}')


if __name__ == '__main__':
    main()
