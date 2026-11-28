"""
Đọc file SisFall: 9 cột ADC thô, 200 Hz.
Chỉ dùng ADXL345 (gia tốc ±16 g, 13 bit) và ITG3200 (con quay ±2000 °/s, 16 bit), bỏ MMA8451Q.
"""
import re
from pathlib import Path

import numpy as np

ACC_SCALE = (2 * 16) / 2 ** 13        # g / LSB
GYRO_SCALE = (2 * 2000) / 2 ** 16     # °/s / LSB
FS_SISFALL = 200

NAME = re.compile(r'^(?P<act>[DF]\d\d)_(?P<subj>S[AE]\d\d)_R(?P<trial>\d\d)\.txt$')


def load_file(path):
    """Trả mảng (N, 6) [ax, ay, az (g), gx, gy, gz (°/s)] ở 200 Hz."""
    text = Path(path).read_text().replace(';', '')
    arr = np.fromstring(','.join(line.strip(',') for line in text.splitlines() if line.strip()), sep=',')
    arr = arr.reshape(-1, 9)
    out = np.empty((arr.shape[0], 6), dtype=np.float32)
    out[:, :3] = arr[:, 0:3] * ACC_SCALE
    out[:, 3:] = arr[:, 3:6] * GYRO_SCALE
    return out


def list_files(root):
    """Danh sách (path, activity, subject, trial), bỏ thư mục rác __MACOSX."""
    items = []
    for p in sorted(Path(root).glob('S[AE][0-9][0-9]/*.txt')):
        m = NAME.match(p.name)
        if m:
            items.append((p, m['act'], m['subj'], int(m['trial'])))
    return items
