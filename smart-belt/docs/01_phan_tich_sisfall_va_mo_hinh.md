# Phân tích dataset SisFall & thiết kế mô hình AI

> Đề tài: **Đai lưng thông minh phát hiện té ngã hỗ trợ công nhân công trường**
> Phạm vi: sản phẩm giữa kỳ — ưu tiên **đơn giản, chạy được, demo được**, không cần tối ưu học thuật.

---

## 1. Tổng quan SisFall

| Mục | Thông tin |
|---|---|
| Tên | **SisFall** – A Fall and Movement Dataset |
| Tác giả | Sucerquia, López, Vargas-Bonilla – Đại học Antioquia (Colombia) |
| Công bố | Tạp chí *Sensors*, 2017, 17(1):198 |
| Người tham gia | 38 người: **23 người trẻ** (19–30 tuổi, mã `SA01`–`SA23`) và **15 người cao tuổi** (60–75 tuổi, mã `SE01`–`SE15`) |
| Hoạt động | **19 loại ADL** (hoạt động thường ngày, `D01`–`D19`) và **15 loại té ngã** (`F01`–`F15`) |
| Số file | ~4.500 file (~2.700 ADL + ~1.800 fall) |
| Tần số lấy mẫu | **200 Hz** |
| Lưu ý | Người cao tuổi **không thực hiện té ngã** (vì an toàn), trừ `SE06` (võ sư Judo 60 tuổi). Vài ADL nguy hiểm cũng bị bỏ ở nhóm cao tuổi. |

**Điểm quan trọng nhất với đề tài:** SisFall được thu bằng **một thiết bị duy nhất đeo ở thắt lưng (vị trí khóa thắt lưng / bụng dưới)** → trùng khớp hoàn toàn với ý tưởng "đai lưng thông minh". Đây là lý do SisFall rất hợp với đề tài.

---

## 2. Thiết bị & vị trí đặt sensor trong SisFall

### 2.1. Phần cứng
Một board tự chế gồm:

| Thành phần | Loại | Dải đo | Độ phân giải | Ghi chú |
|---|---|---|---|---|
| **ADXL345** | Gia tốc kế 3 trục | ±16 g | 13 bit | Dải rộng → bắt được cú va đập mạnh khi ngã |
| **ITG3200** | Con quay hồi chuyển 3 trục | ±2000 °/s | 16 bit | Đo tốc độ xoay thân người |
| **MMA8451Q** | Gia tốc kế 3 trục (thứ 2) | ±8 g | 14 bit | Dự phòng / so sánh, bị bão hòa ở cú va mạnh |
| Vi điều khiển | Kinetis MKL25Z (Freescale FRDM-KL25Z) | | | Ghi ra thẻ SD, pin 1000 mAh |

### 2.2. Vị trí đặt
- **Chỉ 1 vị trí: thắt lưng (waist)**, thiết bị gắn cố định ở phía trước, như khóa dây nịt.
- Lý do các nghiên cứu chọn thắt lưng: gần **trọng tâm cơ thể** → phản ánh chuyển động toàn thân tốt nhất, ít nhiễu từ tay/chân vung vẩy, người dùng dễ chấp nhận đeo.
- Hướng trục (đã đo từ dữ liệu, xem `ai/README.md`): **+X sang phải, +Y hướng xuống đất (đứng yên ay ≈ −0.98 g), +Z ra trước bụng**; con quay ITG3200 cùng hệ trục với ADXL345.
- Đai thật **không cần lắp giống SisFall**: dịch vụ AI quay cửa sổ về hệ SisFall theo biến `DEVICE_UP` (trục chip chĩa lên trời, đai hiện tại là `+z`), mô hình được train để không phụ thuộc hướng xoay ngang.

### 2.3. Định dạng file
- Thư mục theo người: `SA01/`, `SE01/`, ...
- Tên file: `<Hoạt động>_<Người>_<Lần>.txt`, ví dụ `F05_SA12_R03.txt` = té ngã F05, người SA12, lần thử 3.
- Mỗi dòng 9 cột (số nguyên ADC thô), kết thúc bằng `;`:

```
ADXL345_x, ADXL345_y, ADXL345_z, ITG3200_x, ITG3200_y, ITG3200_z, MMA8451Q_x, MMA8451Q_y, MMA8451Q_z;
```

- Công thức đổi sang đơn vị vật lý:

```
giá trị = (2 * Range / 2^Resolution) * AD

ADXL345  : acc [g]   = (2*16   / 2^13) * AD   = AD * 32/8192
ITG3200  : gyro[°/s] = (2*2000 / 2^16) * AD   = AD * 4000/65536
MMA8451Q : acc [g]   = (2*8    / 2^14) * AD   = AD * 16/16384
```

### 2.4. Danh sách hoạt động

**ADL (D01–D19)**

| Mã | Hoạt động | Thời lượng |
|---|---|---|
| D01–D04 | Đi bộ chậm / nhanh, chạy bộ chậm / nhanh | 100 s |
| D05–D06 | Lên/xuống cầu thang chậm / nhanh | 25 s |
| D07–D10 | Ngồi xuống ghế (cao vừa / thấp), chậm / nhanh, rồi đứng dậy | 12 s |
| D11 | Ngồi, cố đứng dậy rồi ngã phịch lại ghế | 12 s |
| D12–D13 | Ngồi → nằm xuống (chậm / nhanh) → ngồi lại | 12 s |
| D14 | Nằm ngửa → nghiêng → ngửa lại | 12 s |
| D15–D16 | Cúi người (có / không gập gối) rồi đứng lên | 12 s |
| D17 | Vào xe ô tô, ngồi, ra khỏi xe | 25 s |
| D18 | **Vấp khi đang đi (không ngã)** | 12 s |
| D19 | **Nhảy nhẹ (với đồ trên cao)** | 12 s |

**Fall (F01–F15)** – mỗi file 15 s

| Mã | Kiểu ngã | Hướng |
|---|---|---|
| F01 / F02 / F03 | Trượt chân khi đi bộ | trước / sau / ngang |
| F04 | Vấp khi đi bộ | trước |
| F05 | Vấp khi chạy bộ | trước |
| F06 | Ngất khi đi bộ, ngã thẳng xuống | dọc |
| F07 | Ngất khi đi bộ, chống tay vào bàn | — |
| F08 / F09 | Ngã khi cố đứng dậy | trước / ngang |
| F10 / F11 / F12 | Ngã khi cố ngồi xuống | trước / sau / ngang |
| F13 / F14 / F15 | Ngã khi đang ngồi (ngất / ngủ gật) | trước / sau / ngang |

> Liên hệ công trường: F01–F05 (trượt, vấp khi đi/chạy) và F06 (ngất do say nắng) là các tình huống **rất sát thực tế công nhân**. D15–D16 (cúi người nhặt đồ) và D18 (vấp nhưng không ngã) là các ADL dễ gây **báo động nhầm** — mô hình phải phân biệt được.

---

## 3. Cần bao nhiêu sensor?

### Kết luận: **1 module IMU 6 trục (MPU6050) đặt ở thắt lưng**

| Lựa chọn | Đánh giá |
|---|---|
| 3 sensor như SisFall (2 accel + 1 gyro) | Không cần. MMA8451Q chỉ là dự phòng, dải ±8 g dễ bão hòa. |
| **1 × MPU6050 (accel 3 trục + gyro 3 trục)** | ✅ **Khuyến nghị.** Rẻ (~30–50k), phổ biến, cấu hình được ±16 g và ±2000 °/s → **khớp đúng dải đo của ADXL345 + ITG3200** trong SisFall. |
| MPU9250 / ICM-20948 (thêm từ kế) | Không cần, SisFall không có từ kế nên không dùng để train được. |

**Phần cứng đai lưng đề xuất (tối giản):**
- ESP32 DevKit (có sẵn WiFi) + MPU6050 (I2C)
- Nút nhấn SOS / hủy báo động
- Buzzer + LED (báo tại chỗ)
- Pin Li-ion 18650 + mạch sạc TP4056
- **GPS NEO-6M** (UART) để hiển thị vị trí công nhân và vị trí té ngã trên bản đồ. GPS không dùng cho model AI, chỉ phục vụ cảnh báo. Trong nhà / dưới tầng hầm GPS mất tín hiệu → hệ thống dùng vị trí cuối cùng đã biết.
- Giao tiếp với server qua **WiFi + MQTT** (xem `02_thiet_ke_he_thong_pipeline.md`).

**Lưu ý đồng bộ dữ liệu thật ↔ dataset** (rất quan trọng, nếu sai mô hình sẽ đoán bậy):
1. Cấu hình MPU6050: `ACCEL_FS = ±16 g`, `GYRO_FS = ±2000 °/s`.
2. Gửi dữ liệu **đã đổi sang g và °/s** (không gửi raw).
3. **Hướng lắp giống SisFall** (xem mục 2.2), nếu không thì hoán đổi / đổi dấu trục trong firmware.
4. Lấy mẫu ở **50 Hz** (bằng tần số sau khi downsample dataset).

---

## 4. Input đầu vào của mô hình

### 4.1. Chọn kênh
Dùng **6 kênh**: 3 trục ADXL345 (acc) + 3 trục ITG3200 (gyro). Bỏ MMA8451Q.

```
Thứ tự kênh cố định (dùng thống nhất mọi nơi):
[ax, ay, az, gx, gy, gz]   đơn vị: g, g, g, °/s, °/s, °/s
```

(Tuỳ chọn thêm kênh thứ 7: `svm = sqrt(ax² + ay² + az²)` — độ lớn gia tốc, giúp mô hình ít phụ thuộc vào hướng lắp. Có thể tính ngay trong bước tiền xử lý.)

### 4.2. Tiền xử lý
| Bước | Chi tiết | Lý do |
|---|---|---|
| 1. Đổi đơn vị | Theo công thức mục 2.3 | Khớp với dữ liệu MPU6050 thật |
| 2. Downsample | 200 Hz → **50 Hz** (lấy 1 mẫu mỗi 4 mẫu, có lọc thông thấp trước hoặc `scipy.signal.decimate`) | 50 Hz đủ cho chuyển động người; giảm 4 lần dữ liệu truyền qua WiFi |
| 3. Cắt cửa sổ | **3 giây = 150 mẫu**, bước trượt 1 s khi chạy thật | Cú ngã (từ mất thăng bằng → va chạm → nằm yên) diễn ra trong ~1–2 s |
| 4. Chuẩn hoá | Z-score theo từng kênh, **mean/std tính trên tập train**, lưu vào file `model_meta.json` | Dùng lại y hệt ở FastAPI |

→ **Shape input:** `(150, 6)` cho mỗi mẫu (hoặc `(6, 150)` nếu dùng Conv1d của PyTorch).

### 4.3. Cách gán nhãn cửa sổ (phần dễ sai nhất)
- **File ADL (Dxx):** cắt cửa sổ trượt 3 s, overlap 50%, tất cả nhãn `ADL`. Các file 100 s (D01–D04) sinh rất nhiều cửa sổ → giới hạn tối đa ~10 cửa sổ/file để tránh lệch dữ liệu.
- **File Fall (Fxx):** file dài 15 s nhưng phần ngã thật chỉ ~1–2 s. **Không** gán nhãn fall cho mọi cửa sổ. Cách làm đơn giản:
  1. Tính `svm` cho cả file, tìm vị trí **đỉnh va chạm** (svm lớn nhất).
  2. Lấy cửa sổ 3 s chứa đỉnh đó (đỉnh nằm khoảng 1–2 s tính từ đầu cửa sổ) → nhãn `FALL`.
  3. Data augmentation: dịch cửa sổ ±0.25 s, ±0.5 s quanh đỉnh → thêm 4 mẫu FALL mỗi file.
  4. Phần đầu file (trước khi ngã, đang đi/đứng) có thể lấy làm thêm mẫu `ADL` (tuỳ chọn).

### 4.4. Chia train/test — **chia theo người**, không chia ngẫu nhiên cửa sổ
- Nếu chia ngẫu nhiên, các cửa sổ chồng lấp của cùng 1 lần thử rơi vào cả train và test → accuracy ảo ~99%.
- Đề xuất: train `SA01–SA17`, test `SA18–SA23` (+ SE làm tập test ADL để kiểm tra báo nhầm ở người lớn tuổi). Hoặc 5-fold theo người nếu muốn đẹp báo cáo.

---

## 5. Output: nên chia mấy class?

### Khuyến nghị: **2 class cho mô hình AI** + **trạng thái cảnh báo do backend xử lý bằng luật**

| classId | Tên | Gồm |
|---|---|---|
| 0 | `ADL` | D01–D19 (mọi hoạt động bình thường, kể cả vấp không ngã, nhảy, cúi) |
| 1 | `FALL` | F01–F15 |

**Tại sao không chia nhiều class hơn?**
- Mục tiêu sản phẩm là **"có ngã hay không để báo cứu"**. Nhị phân cho độ chính xác cao nhất, dễ giải thích, dễ đánh giá (sensitivity/specificity).
- Chia 34 class (từng hoạt động) → dữ liệu mỗi class ít, độ chính xác thấp, không có ý nghĩa cho người giám sát.

**Trạng thái hiển thị trên web** (do backend quyết định, không phải model):

```
NORMAL ──(model: FALL, prob ≥ 0.8)──► FALL_DETECTED ──(15s không bấm hủy trên đai)──► ALERT (gửi cảnh báo)
   ▲                                       │
   └──────────(công nhân bấm nút hủy)───────┘
SOS: công nhân bấm giữ nút 3s bất cứ lúc nào → ALERT ngay
OFFLINE: không nhận dữ liệu > 10s
```

### Phương án mở rộng (nếu muốn "điểm cộng")
**4 class theo hướng ngã:** `ADL`, `FALL_FORWARD`, `FALL_BACKWARD`, `FALL_LATERAL` (gom F01/F04/F05/F08/F10/F13 = trước; F02/F11/F14 = sau; F03/F09/F12/F15 = ngang; F06/F07 xếp vào trước hoặc bỏ). Hướng ngã giúp đội cứu hộ đoán chấn thương (ngã ngửa → nguy cơ chấn thương đầu). Chỉ làm sau khi bản 2 class đã chạy ổn; API thiết kế sẵn để thay model mà không đổi code (xem file pipeline).

---

## 6. Chọn mô hình

### Khuyến nghị: **1D-CNN nhỏ** (mô hình chính) + **Random Forest** (baseline để so sánh trong báo cáo)

| Mô hình | Ưu | Nhược | Vai trò |
|---|---|---|---|
| Ngưỡng (SVM > 2.5 g) | Không cần train | Báo nhầm nhiều (nhảy, ngồi phịch) | Chỉ để so sánh / lọc trên ESP32 |
| **Random Forest + đặc trưng thống kê** | Train vài giây, dễ giải thích | Phải tự trích đặc trưng | Baseline |
| **1D-CNN** | Tự học đặc trưng từ tín hiệu thô, nhẹ (~50k tham số), train CPU vài phút, chính xác cao | Cần chuẩn hoá đúng | ✅ **Mô hình chính** |
| CNN-LSTM / Transformer | Chính xác hơn chút | Phức tạp, không cần thiết cho giữa kỳ | Không dùng |

### 6.1. Kiến trúc 1D-CNN đề xuất (PyTorch)

```
Input (batch, 6, 150)
 → Conv1d(6→32, k=5) → BatchNorm → ReLU → MaxPool(2)
 → Conv1d(32→64, k=5) → BatchNorm → ReLU → MaxPool(2)
 → Conv1d(64→64, k=3) → BatchNorm → ReLU
 → GlobalAveragePooling1d
 → Dropout(0.3) → Linear(64→2)
Output: logits 2 class → softmax
```

- Loss: `CrossEntropyLoss` với **class weight** (FALL ít hơn ADL).
- Optimizer: Adam lr=1e-3, 30–50 epoch, early stopping theo F1 trên validation.
- Xuất model: `fall_cnn.pt` (TorchScript) hoặc `fall_cnn.onnx` (FastAPI chạy bằng `onnxruntime`, nhẹ hơn cài cả PyTorch).

### 6.2. Baseline Random Forest
Mỗi kênh (6 kênh + svm) trích: mean, std, min, max, range, đỉnh svm, năng lượng → ~40 đặc trưng. `RandomForestClassifier(n_estimators=200, class_weight="balanced")`.

### 6.3. Chỉ số đánh giá cần báo cáo
- **Sensitivity (Recall FALL)** – quan trọng nhất: bỏ sót ngã = nguy hiểm.
- **Specificity** – báo nhầm nhiều thì công nhân tắt thiết bị.
- F1-score, Confusion matrix, so sánh RF vs CNN vs Ngưỡng.
- Tham khảo: các bài báo trên SisFall thường báo cáo độ chính xác trên ~95% với CNN; mục tiêu thực tế cho giữa kỳ: **Sensitivity ≥ 90%, Specificity ≥ 90%** là đẹp.

---

## 7. Tóm tắt quyết định

| Câu hỏi | Quyết định |
|---|---|
| Số sensor | **1 × MPU6050** (6 trục) ở thắt lưng, ±16 g / ±2000 °/s |
| Kênh dùng từ SisFall | ADXL345 (acc) + ITG3200 (gyro) — bỏ MMA8451Q |
| Tần số | Downsample 200 → **50 Hz** |
| Input | Cửa sổ **3 s = 150 × 6** `[ax, ay, az, gx, gy, gz]`, đơn vị g & °/s, z-score |
| Output | **2 class**: `ADL` / `FALL` (+ trạng thái cảnh báo bằng luật ở backend) |
| Mô hình | **1D-CNN** (chính) + Random Forest (baseline) |
| Chia dữ liệu | **Theo người** (subject-wise) |
| Triển khai | FastAPI + ONNX Runtime, input cửa sổ 150 mẫu, trả xác suất |
| Phần cứng | ESP32 + MPU6050 + GPS NEO-6M + buzzer + nút SOS, gửi dữ liệu qua **MQTT** |
| Demo không cần phần cứng | Script **simulator** phát lại file SisFall vào hệ thống như 1 đai thật |

## 8. Việc cần làm phía AI (checklist)
1. [ ] Tải SisFall, viết `prepare_dataset.py`: đọc file → đổi đơn vị → downsample → cắt cửa sổ → gán nhãn → lưu `X.npy`, `y.npy`, `subjects.npy`.
2. [ ] Kiểm tra trục thẳng đứng (mục 2.2), ghi vào `model_meta.json`.
3. [ ] Train RF baseline → ghi kết quả.
4. [ ] Train 1D-CNN → xuất ONNX + `model_meta.json` (mean, std, window, sample_rate, channels, classes, threshold).
5. [ ] Vẽ confusion matrix, bảng so sánh cho báo cáo.
6. [ ] Tích hợp vào FastAPI theo contract trong `02_thiet_ke_he_thong_pipeline.md`.
