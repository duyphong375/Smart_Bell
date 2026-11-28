# AI phát hiện té ngã (SisFall → 1D-CNN → ONNX → FastAPI)

Dịch vụ nhận cửa sổ 3 s (150 mẫu × 6 kênh, 50 Hz) từ backend và trả xác suất té ngã.
Backend gọi `POST /predict` mỗi giây, cửa sổ trượt 1 s (docs/02 §5).

```
ai/
├── models/                 fall_cnn.onnx (247 KB) + model_meta.json: dùng ngay, không cần train lại
├── service/app.py          FastAPI + onnxruntime: /predict, /health
├── service/test_service.py kiểm tra phép quay trục + /predict với đai giả lập lắp như thật
├── training/               sisfall.py, prepare_dataset.py, train.py
└── data/                   (gitignore) SisFall tải về + windows.npz
```

## Chạy dịch vụ

```bash
cd ai
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt          # Linux/macOS: .venv/bin/pip
.venv/Scripts/python -m uvicorn --app-dir service app:app --port 8000
```

Trong `backend/.env`: `AI_URL=http://localhost:8000`, `AI_MOCK=false`.
Dịch vụ tắt hoặc lỗi → backend tự dùng lại ngưỡng 2.5 g (mock), không làm rơi cảnh báo.

### Hướng lắp đai: biến `DEVICE_UP`

Mô hình dùng hệ trục SisFall và **không phụ thuộc** đai xoay thế nào trên mặt phẳng ngang
(train với xoay ngẫu nhiên quanh trục đứng + lật gương). Chỉ cần khai báo **trục chip nào chĩa lên trời** khi công nhân đứng thẳng:

| Khi đứng yên, trục có giá trị ≈ | `DEVICE_UP` |
|---|---|
| Z ≈ +1 g (đai hiện tại) | `+z` (mặc định) |
| Z ≈ −1 g | `-z` |
| Y ≈ −1 g | `-y` |
| X ≈ +1 g | `+x` |

Có thể điền cả vectơ trung bình đo được, ví dụ `DEVICE_UP=-0.11,0.02,0.96`. Khai báo sai làm độ nhạy tụt còn ~80%.

## Hệ trục SisFall (đo từ chính dữ liệu, 23 người trẻ)

| Tình huống | ax | ay | az |
|---|---|---|---|
| Đứng / đi bộ | +0.01 | **−0.98** | −0.12 |
| Nằm sấp sau ngã về trước (F01) | −0.05 | +0.23 | **−0.84** |
| Nằm ngửa sau ngã ra sau (F02) | +0.07 | −0.02 | **+0.80** |
| Nằm nghiêng sau ngã ngang (F03) | **−0.71** | +0.07 | +0.12 |

→ **+X sang phải, +Y hướng xuống đất, +Z ra trước bụng**; con quay ITG3200 cùng hệ trục với ADXL345.

## Train lại

```bash
.venv/Scripts/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/Scripts/pip install -r requirements-train.txt
# Tải https://huggingface.co/datasets/Trupal7/Sisfall_Dataset → giải nén vào ai/data/SisFall_dataset
cd training
python prepare_dataset.py     # ~30 s → data/windows.npz (53 557 cửa sổ)
python train.py               # ~13 phút CPU → models/fall_cnn.onnx + model_meta.json
python ../service/test_service.py
```

Tiền xử lý tái hiện đúng đai: lọc thấp 44 Hz (DLPF của MPU6050) rồi lấy 1 mẫu / 20 ms, ±16 g, ±2000 °/s.
Nhãn: cửa sổ FALL đặt đỉnh va chạm ở 0.75–2.25 s; ADL trượt 1 s trên file Dxx và đoạn đi bộ trước khi ngã của Fxx.

## Kết quả (10 người test không có trong train: SA19–SA23, SE11–SE15)

| Ngưỡng | Độ nhạy (cửa sổ) | Độ đặc hiệu | Cú ngã phát hiện được | Báo nhầm |
|---|---|---|---|---|
| 0.5 | 99.2% | 100% | 100% | 0 / 10 316 cửa sổ ADL |
| **0.8** (FALL_THRESHOLD) | 99.1% | 100% | 100% | 0 |

**Giới hạn:** SisFall do người trẻ đóng giả ngã trên nệm và không có động tác công trường (leo thang, nhảy xuống bậc,
vác nặng, đóng búa). Ngoài thực tế tỉ lệ báo nhầm sẽ cao hơn con số trên; cửa sổ hủy 15 s trên đai là lớp bảo vệ thứ hai.
Nên ghi dữ liệu thật từ đai (đặc biệt các động tác trên) để kiểm tra và train bổ sung.

Dữ liệu: Sucerquia, López, Vargas-Bonilla (2017), *SisFall: A Fall and Movement Dataset*, Sensors 17(1):198, CC BY 4.0.
