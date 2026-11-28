# Phần AI của Smart Belt đang làm gì

Tài liệu gồm 2 phần:
- **Phần I (mục 1–10):** giải thích dễ hiểu, có ví dụ.
- **Phần II (K1–K17):** chi tiết từng kỹ thuật, thông số và số liệu, dùng để viết báo cáo.

Phần I giải thích toàn bộ phần AI phát hiện té ngã theo thứ tự dữ liệu đi qua:
dataset → tiền xử lý → chuyển trục → mô hình → chạy thật trên đai → cách hiểu kết quả khi test.

Code liên quan: [ai/training/](../ai/training) (chuẩn bị dữ liệu, train), [ai/service/app.py](../ai/service/app.py) (dịch vụ chạy thật),
[dashboard/backend/src/services/ai.service.js](../dashboard/backend/src/services/ai.service.js) (backend gọi AI).

---

## 1. Bức tranh tổng thể

```
 ĐAI (ESP32 + MPU6050)              BACKEND (Node.js)                     DỊCH VỤ AI (FastAPI)
 ─────────────────────              ─────────────────                     ────────────────────
 Đọc cảm biến 50 lần/giây    ──►    Gom thành cửa sổ 3 giây     ──►       1. Quay trục chip → hệ SisFall
 Mỗi giây gửi 1 gói 50 mẫu          (150 mẫu), trượt mỗi 1 giây           2. Mô hình CNN → xác suất ngã
 [ax, ay, az, gx, gy, gz]           ◄── nhận xác suất ngã       ◄──       3. Trả {label, probability}
                                    │
                                    ├─ xác suất ≥ 0.8 → "Nghi ngã", bật còi trên đai
                                    ├─ 15 giây không bấm hủy → "Báo động", popup + chuông trên web
                                    └─ bấm hủy trên đai → về "An toàn"
```

Mô hình **chỉ trả lời một câu hỏi**: *"3 giây vừa rồi có giống một cú ngã không?"* (xác suất 0 → 1).
Mọi thứ còn lại (còi, 15 giây chờ hủy, cảnh báo, gọi người thân) là luật của backend, không phải AI.

---

## 2. Dữ liệu train: SisFall

| | |
|---|---|
| Nguồn | SisFall (Đại học Antioquia, Colombia, 2017), bản trên HuggingFace `Trupal7/Sisfall_Dataset` |
| Người tham gia | 23 người trẻ (SA01–SA23) + 15 người cao tuổi (SE01–SE15) |
| Hoạt động | 19 loại sinh hoạt thường ngày (D01–D19) + 15 kiểu ngã (F01–F15) |
| Số file | 4 505 file, mỗi file là một lần thực hiện một hoạt động |
| Vị trí cảm biến | **Một thiết bị gắn ở thắt lưng**: trùng với đai lưng của mình, đây là lý do chọn SisFall |
| Cảm biến dùng | ADXL345 (gia tốc ±16 g) + ITG3200 (con quay ±2000 °/s). Bỏ cảm biến thứ ba MMA8451Q |
| Tần số | 200 mẫu/giây |

Ví dụ hoạt động sinh hoạt: đi bộ, chạy bộ, lên xuống cầu thang, ngồi xuống đứng lên, nằm xuống, cúi người, vào xe, **vấp khi đi (không ngã)**, **nhảy nhẹ**.
Ví dụ kiểu ngã: trượt ngã về trước / sau / sang bên, vấp ngã khi chạy, ngất xỉu ngã thẳng xuống, ngã khi đang đứng dậy hoặc ngồi xuống.

Người cao tuổi chỉ làm các hoạt động sinh hoạt (trừ SE06 là võ sư Judo có làm cả ngã), nên dữ liệu ngã chủ yếu từ người trẻ ngã trên nệm.

Mỗi dòng file là số thô từ cảm biến, đổi ra đơn vị thật bằng:

```
gia tốc [g]    = số thô × 32 / 8192       (ADXL345: dải ±16 g, 13 bit)
con quay [°/s] = số thô × 4000 / 65536    (ITG3200: dải ±2000 °/s, 16 bit)
```

MPU6050 trên đai cũng được firmware đặt đúng dải ±16 g và ±2000 °/s, nên cùng đơn vị với dữ liệu train.

---

## 3. Tiền xử lý: làm dữ liệu SisFall giống hệt dữ liệu đai gửi lên

Nguyên tắc: mô hình chỉ đoán đúng nếu dữ liệu lúc chạy thật **giống** dữ liệu lúc học.
Vì vậy tiền xử lý không "làm đẹp" dữ liệu, mà **bắt chước đúng cách đai lấy mẫu** ([prepare_dataset.py](../ai/training/prepare_dataset.py)).

### 3.1. Từ 200 Hz xuống 50 Hz như MPU6050

Đai: MPU6050 bật bộ lọc thông thấp nội (DLPF) ~44 Hz, ESP32 đọc **1 mẫu mỗi 20 ms** (50 Hz), không lấy trung bình.

Tiền xử lý làm y như vậy:
1. Lọc thông thấp 44 Hz (bộ lọc Butterworth bậc 2, chạy một chiều theo thời gian như phần cứng thật).
2. Lấy 1 trong 4 mẫu (200 → 50 Hz). Điểm bắt đầu lấy (lệch 0, 1, 2 hay 3 mẫu) chọn ngẫu nhiên cho mỗi file,
   vì đai thật cũng không "canh" đúng thời điểm nào.

### 3.2. Cắt cửa sổ 3 giây và gán nhãn

**Cửa sổ** là một đoạn dữ liệu dài cố định **3 giây = 150 mẫu**, mỗi mẫu 6 số `[ax, ay, az, gx, gy, gz]` → mảng 150 × 6.
Mô hình chỉ nhận đầu vào kích thước cố định này.

**Vì sao phải cắt file SisFall ra:**

1. *Khi chạy thật mô hình chỉ thấy 3 giây gần nhất*, vì không thể chờ hết 15 hay 100 giây mới báo ngã. Train phải trên đúng loại đầu vào đó.
2. *Một file "ngã" phần lớn không phải ngã.* File F01 dài 15 s:
   ```
   0 s ───── đi bộ ───── 6 s │ mất thăng bằng → rơi → đập │ 7.5 s ───── nằm yên ───── 15 s
                             └──── cú ngã thật ~1.5 s ────┘
   ```
   Cú ngã chỉ chiếm ~10% file. Gán cả file là "NGÃ" thì mô hình học sai rằng đi bộ và nằm yên cũng là ngã.
3. *Trong 3 giây, cú ngã có thể rơi vào đầu, giữa hay cuối*: cắt nhiều vị trí giúp mô hình quen mọi trường hợp.
4. *Nhiều mẫu học hơn*: 4 505 file → 53 557 cửa sổ (mẫu ngã từ ~1 800 lên 12 585).

**Cách backend trượt cửa sổ khi chạy thật** (mỗi giây lấy lại 3 giây gần nhất, các cửa sổ chồng nhau 2 giây):

```
thời gian (giây)   0    1    2    3    4    5    6    7    8    9
dữ liệu đai        |────|────|────|────|────|────|────|────|────|
                                          ↓ ngã, va chạm lúc 6.4 s
cửa sổ lúc 3 s     [==============]                                  → 0.00
cửa sổ lúc 4 s          [==============]                             → 0.00
cửa sổ lúc 5 s               [==============]                        → 0.01
cửa sổ lúc 6 s                    [==============]                   → 0.02 (chưa tới va chạm)
cửa sổ lúc 7 s                         [======X=======]              → 0.99 ← va chạm ở giây 2.4 của cửa sổ
cửa sổ lúc 8 s                              [==X===========]         → 0.99 ← va chạm ở giây 1.4
cửa sổ lúc 9 s                                   [X==============]   → cao ← va chạm ở giây 0.4
```

Cửa sổ đầu tiên đạt ≥ 0.8 (lúc 7 s) chuyển đai sang "Nghi ngã"; các cửa sổ sau bị bỏ qua vì trạng thái không còn "An toàn".
Dù ngã lúc nào, luôn có một cửa sổ chứa va chạm ở khoảng giây 1 – 2 (ở đây là cửa sổ lúc 8 s).

**Cách cắt dữ liệu train:**

| Loại cửa sổ | Cách cắt | Nhãn |
|---|---|---|
| **Cú ngã** | Tìm thời điểm va chạm mạnh nhất trong file Fxx. Cắt 7 cửa sổ sao cho va chạm nằm ở giây 0.75, 1.0, … 2.25 của cửa sổ | NGÃ |
| **Sinh hoạt** | File Dxx: cắt trượt mỗi 1 giây. File dài 100 s (đi bộ, chạy) chỉ lấy tối đa 24 cửa sổ để không lấn át | BÌNH THƯỜNG |
| **Đoạn trước khi ngã** | Trong file Fxx, phần đi bộ / đứng trước lúc ngã (kết thúc sớm hơn va chạm ≥ 1 s) | BÌNH THƯỜNG |
| Đoạn nằm sau khi ngã | Bỏ, không dùng | (không gán) |

Vì sao đặt va chạm ở 0.75 – 2.25 s: backend trượt cửa sổ từng giây, nên với bất kỳ cú ngã nào cũng luôn có một cửa sổ chứa va chạm ở khoảng giây 1 – 2.
"Đoạn trước khi ngã" là dữ liệu khó: cũng đi bộ, cũng trượt chân, nhưng chưa ngã. Nó dạy mô hình không báo quá sớm.

Kết quả: **53 557 cửa sổ** = 12 585 cửa sổ ngã + 40 972 cửa sổ bình thường, mỗi cửa sổ là mảng 150 × 6.

### 3.3. Chia dữ liệu theo NGƯỜI

| Tập | Người | Số cửa sổ (ngã) |
|---|---|---|
| Train | 22 người còn lại | 33 039 (8 399) |
| Validation (chọn mô hình tốt nhất) | SA16–18, SE08–10 | 7 591 (1 575) |
| Test (chấm điểm cuối) | SA19–23, SE11–15 | 12 927 (2 611) |

Chia theo người chứ không chia ngẫu nhiên cửa sổ: nếu cùng một người, cùng một lần ngã có cửa sổ ở cả train và test thì điểm sẽ cao ảo.
Chia theo người nghĩa là điểm test = độ chính xác trên **người lạ** mô hình chưa từng thấy, giống lúc dùng cho công nhân thật.

---

## 4. Chuyển trục: đai lắp khác SisFall mà vẫn dùng được

Đây là phần dễ sai nhất và quan trọng nhất.

### 4.1. Hệ trục của SisFall (đo từ chính dữ liệu)

Tài liệu của SisFall không ghi cảm biến được lắp theo hướng nào, nên em đo: lấy trung bình gia tốc ở các tư thế biết trước.

| Tư thế | ax | ay | az | Kết luận |
|---|---|---|---|---|
| Đứng / đi bộ | +0.01 | **−0.98** | −0.12 | trọng lực nằm trên Y, dấu âm |
| Nằm sấp (sau ngã về trước) | −0.05 | +0.23 | **−0.84** | mặt trước chạm đất → Z âm |
| Nằm ngửa (sau ngã ra sau) | +0.07 | −0.02 | **+0.80** | lưng chạm đất → Z dương |
| Nằm nghiêng (sau ngã ngang) | **−0.71** | +0.07 | +0.12 | trọng lực sang X |

Quy tắc đọc: gia tốc kế đứng yên đo được **+1 g trên trục chĩa LÊN trời** (nó đo lực nâng của mặt đất, ngược chiều trọng lực).

→ **SisFall: +Y chĩa xuống đất, +Z chĩa ra trước bụng, +X chĩa sang phải người đeo.**
Con quay ITG3200 cũng cùng hệ trục đó (đã kiểm tra bằng động tác cúi người).

### 4.2. Hệ trục của đai hiện tại

Từ màn hình chi tiết đai lúc đeo và đứng yên: **X = −0.11, Y = +0.02, Z = +0.96 g**.

```
          +Z (lên trời)
           ▲
           │   mạch MPU6050 nằm ngang, mặt chip ngửa lên
           │
   ────────┼──────── +X, +Y nằm ngang (một trục trước/sau, một trục trái/phải)
```

- **Z chĩa lên trời**: mạch được đặt nằm ngang trên đai.
- X, Y nằm ngang. X = −0.11 nghĩa là mạch hơi nghiêng khoảng 6°, không ảnh hưởng.
- Muốn biết trục nào chĩa ra trước: đeo đai, cúi gập người về trước; trục nào về gần −1 g thì chiều + của nó chĩa ra trước bụng.

So với SisFall: SisFall có trục đứng là **Y chĩa xuống**, đai của mình có trục đứng là **Z chĩa lên**. Nếu đưa thẳng dữ liệu vào,
mô hình sẽ tưởng công nhân lúc nào cũng đang nằm, và đoán sai.

### 4.3. Cách giải quyết: quay dữ liệu, không bắt lắp lại đai

Firmware **gửi nguyên trục chip**. Dịch vụ AI quay mỗi cửa sổ về hệ SisFall trước khi đưa vào mô hình.
Chỉ cần khai báo một thông tin: **trục nào của đai chĩa lên trời khi đứng thẳng**, biến `DEVICE_UP` (mặc định `+z`).

Với `DEVICE_UP=+z`, phép quay là:

```
x_SisFall =  x_chip
y_SisFall = −z_chip      (trục đứng: chip chĩa lên, SisFall chĩa xuống → đổi dấu)
z_SisFall =  y_chip
```

Áp dụng **giống hệt** cho 3 trục gia tốc và 3 trục con quay.

Kiểm tra: đứng yên chip đo (0, 0, +1) → sau khi quay thành (0, −1, 0), đúng như người đứng trong SisFall.

**Vì sao phải là phép quay chứ không đổi dấu tùy ý:** con quay đo chiều xoay (theo quy tắc bàn tay phải). Nếu chỉ đổi chỗ 2 trục
mà không đổi dấu một trục, hệ trục bị "soi gương" và chiều xoay đọc ra sẽ ngược. Phép quay giữ nguyên quy tắc bàn tay phải
nên gia tốc và con quay cùng đúng. Vì thế nên đổi trục bằng `DEVICE_UP` ở dịch vụ AI, không chỉnh tay `AXIS_SIGN` trong firmware.

### 4.4. Còn hai trục nằm ngang thì sao?

Phép quay trên đưa `y_chip` thành trục "ra trước" của SisFall, nhưng thực tế `y_chip` có thể đang chĩa sang ngang. **Không sao**, vì lúc train
mô hình đã được cho xem dữ liệu **xoay ngẫu nhiên quanh trục đứng 0–360°** và **lật gương trái/phải**. Nó học được rằng
"ngã là ngã, dù đai xoay hướng nào trên bụng". Chỉ trục đứng là phải đúng.

Đã kiểm chứng:

| Thí nghiệm (dữ liệu test SisFall giả lập đai lắp như đai thật, xoay ngang ngẫu nhiên) | Độ nhạy | Độ đặc hiệu |
|---|---|---|
| Khai báo đúng `DEVICE_UP=+z` | 98.8% | 100% |
| Khai báo sai (coi như đai lắp giống SisFall) | 79.8% | 98.4% |

Khai báo sai làm bỏ sót 1/5 cú ngã và báo nhầm thường xuyên, nên **nếu đổi cách lắp mạch trên đai, phải đổi `DEVICE_UP`**:

| Khi đứng yên, trục có giá trị ≈ | `DEVICE_UP` |
|---|---|
| Z ≈ +1 g (đai hiện tại) | `+z` |
| Z ≈ −1 g | `-z` |
| Y ≈ +1 g / −1 g | `+y` / `-y` |
| X ≈ +1 g / −1 g | `+x` / `-x` |

---

## 5. Tăng cường dữ liệu lúc train

Mỗi lần mô hình học một cửa sổ, cửa sổ đó bị biến đổi ngẫu nhiên một chút ([train.py](../ai/training/train.py), hàm `augment`):

| Biến đổi | Mô phỏng điều gì ngoài thực tế |
|---|---|
| Xoay quanh trục đứng 0–360° | Mạch trên đai xoay hướng nào cũng được |
| Lật gương trái ↔ phải | Ngã sang trái hay phải như nhau |
| Nghiêng ngẫu nhiên ~6° (tối đa 12°) | Đai đeo lệch, bụng to/nhỏ, mạch dán không phẳng |
| Biên độ ±6%, thêm nhiễu nhỏ | Sai số giữa các con MPU6050 |
| Lệch 0 của con quay (~1.5 °/s) | Con quay trôi, hiệu chuẩn chưa chuẩn |
| Dịch thời gian ±0.1 s | Va chạm không rơi đúng một vị trí cố định |

---

## 6. Mô hình: mạng tích chập 1 chiều (1D-CNN)

**Đầu vào:** cửa sổ 150 mẫu × 6 kênh (ax, ay, az, gx, gy, gz) trong hệ SisFall.

Bên trong mô hình tự tính thêm 2 kênh: **độ lớn gia tốc |a|** và **độ lớn vận tốc góc |ω|**. Hai kênh này không đổi dù đai xoay thế nào,
nên giúp mô hình ổn định. Tổng 8 kênh được chuẩn hóa (trừ trung bình, chia độ lệch chuẩn tính trên tập train).

```
(150 mẫu × 8 kênh)
  → Conv 7 mẫu, 32 bộ lọc → chuẩn hóa → ReLU → gộp ½      nhận dạng mẫu hình ngắn: rung, va đập
  → Conv 5 mẫu, 64 bộ lọc → chuẩn hóa → ReLU → gộp ½
  → Conv 5 mẫu, 64 bộ lọc → chuẩn hóa → ReLU               ghép thành mẫu hình dài hơn: rơi → đập → nằm
  → Conv 3 mẫu, 96 bộ lọc → chuẩn hóa → ReLU
  → trung bình + lớn nhất theo thời gian                   "có xảy ra ở đâu đó trong 3 giây không"
  → 2 lớp kết nối đầy đủ → sigmoid → xác suất ngã 0..1
```

- **61 025 tham số**, file ONNX chỉ **247 KB**, chạy mỗi cửa sổ vài mili giây trên CPU.
- Lớp "lớn nhất theo thời gian" làm mô hình không quan tâm va chạm nằm ở giây nào trong cửa sổ.
- Train 30 vòng (epoch), bộ tối ưu AdamW, hàm mất mát có trọng số (cửa sổ ngã nặng gấp ~2.9 lần vì ít hơn cửa sổ bình thường).
- Giữ lại mô hình của vòng có điểm tốt nhất trên tập validation.

Mô hình được xuất ra `ai/models/fall_cnn.onnx`, phần chuẩn hóa nằm luôn bên trong file. Thông số kèm theo ở `ai/models/model_meta.json`.

### Đầu ra: 2 lớp nhưng chỉ 1 con số

Bài toán có 2 lớp **NGÃ** và **BÌNH THƯỜNG**, nhưng mô hình chỉ xuất **1 số**: xác suất ngã `p` (lớp cuối là sigmoid).
Xác suất bình thường tự suy ra: `P(bình thường) = 1 − p`. Với 2 lớp, 1 sigmoid tương đương 2 đầu ra softmax nhưng gọn hơn.

Dịch vụ AI đổi `p` thành câu trả lời cho backend:

```
fall_probability = p
label            = "FALL" nếu p ≥ 0.5, ngược lại "ADL" (bình thường)
probability      = p nếu label là FALL, 1 − p nếu label là ADL   (độ tin vào label)
```

Backend báo "Nghi ngã" khi `label = FALL` **và** `probability ≥ FALL_THRESHOLD (0.8)`.

| 3 giây vừa rồi | p | Dịch vụ AI trả | Web "Khả năng ngã" | Backend |
|---|---|---|---|---|
| Đứng yên | 0.00 | ADL, probability 1.00 | 0% | không làm gì |
| Đi bộ | 0.02 | ADL, probability 0.98 | 2% | không làm gì |
| Ngồi phịch xuống ghế | 0.40 | ADL, probability 0.60 | 40% | không làm gì |
| Động tác lạ, mô hình phân vân | 0.65 | FALL, probability 0.65 | 65% | bỏ qua vì < 0.8 |
| Ngã: rơi → đập → nằm | 0.97 | FALL, probability 0.97 | 97% | **Nghi ngã**, bật còi, đếm 15 s |

(Các giá trị p ở bảng là minh họa. Thực tế mô hình này hầu như luôn cho p sát 0 hoặc sát 1.)

### Mô hình "nhìn" vào đâu để quyết định?

Em thử lấy các cú ngã thật trong tập test rồi xóa bớt từng đặc điểm, xem mô hình còn nhận ra không:

| Cú ngã SisFall (người test) | Tỉ lệ nhận ra |
|---|---|
| Nguyên bản | **99.1%** |
| Xóa cú va chạm (nén gia tốc quanh đỉnh về ≤ 1.3 g) | 12.7% |
| Sau va chạm vẫn chuyển động mạnh (không nằm yên) | 42.2% |
| Sau va chạm đứng thẳng lại (không nằm) | 90.3% |

→ Mô hình nhận ra ngã chủ yếu nhờ **chuỗi sự kiện: mất thăng bằng / rơi → va chạm mạnh → ngay sau đó yên lại**.
Chỉ có va chạm mà không có phần trước và sau (lắc, đập mạnh) thì không đủ. Tư thế nằm sau ngã chỉ góp phần nhỏ.

---

## 7. Kết quả trên 10 người test chưa từng thấy

| Ngưỡng | Độ nhạy (cửa sổ ngã bắt được) | Độ đặc hiệu (cửa sổ bình thường không báo) | Cú ngã phát hiện được |
|---|---|---|---|
| 0.5 | 99.2% | 100% | 100% |
| **0.8** (đang dùng, `FALL_THRESHOLD`) | 99.1% (bỏ sót 24 / 2 611) | 100% (0 / 10 316 báo nhầm) | 100% |
| 0.95 | 98.9% | 100% | 100% |

Không có hoạt động sinh hoạt nào bị báo nhầm, kể cả chạy bộ nhanh (D04), nhảy (D19), vấp khi đi (D18), ngồi phịch xuống ghế (D10).
Mô hình gần như luôn trả xác suất sát 0 hoặc sát 1, nên đổi ngưỡng trong khoảng 0.5–0.95 kết quả gần như không đổi.

**Giới hạn cần biết:** SisFall là người trẻ ngã có chủ ý lên nệm, không có động tác công trường (leo thang, nhảy xuống từ bậc cao,
vác nặng, đóng búa). Ngoài công trường tỉ lệ báo nhầm sẽ cao hơn con số trên. Lớp bảo vệ thứ hai là 15 giây chờ công nhân tự bấm hủy.

---

## 8. Khi chạy thật: từng bước và độ trễ

1. Đai đọc cảm biến 50 lần/giây, mỗi giây gửi một gói 50 mẫu qua MQTT.
2. Backend nối vào bộ đệm. Khi đủ 150 mẫu (3 giây đầu tiên sau khi bật hoặc sau khi hủy) thì gửi cửa sổ cho AI, giữ lại 100 mẫu cuối → mỗi giây sau đó chạy AI một lần.
3. Dịch vụ AI quay trục (`DEVICE_UP`), chạy mô hình, trả `{ label, probability, fall_probability }`.
4. `label = FALL` và xác suất ≥ `FALL_THRESHOLD` (0.8) → trạng thái **Nghi ngã**, backend ra lệnh bật còi trên đai.
5. 15 giây (`CANCEL_TIMEOUT_SEC`) công nhân không bấm nút → **Báo động**: popup, chuông trên web, lưu cảnh báo, hiện số người thân.

**Độ trễ từ lúc va chạm tới "Nghi ngã":** tối đa 1 giây chờ đai gửi gói chứa va chạm, cộng 0–1 giây nếu cú ngã nhẹ
cần thêm phần "nằm yên" sau va chạm mới đủ chắc. Tổng thường **1–2 giây**.

Nếu dịch vụ AI tắt hoặc lỗi, backend tự chuyển về luật mock (mục 9) để không mất cảnh báo.

---

## 9. Vì sao test "phải lắc mạnh rồi để yên thì nó mới nhận"

Kết luận trước: **đó là hành vi của chế độ mock, không phải của mô hình AI.**

`dashboard/backend/.env` đang có `AI_MOCK=true`. Ở chế độ này backend **không gọi mô hình**, chỉ dùng luật đơn giản:

```
nếu trong 3 giây vừa rồi có lúc tổng gia tốc |a| > 2.5 g  →  NGÃ
```

Dấu hiệu nhận biết đang chạy mock: ở trang chi tiết đai, lúc đứng yên ô **"Khả năng ngã (AI)" hiện khoảng 18%**
(công thức mock cho 18% khi |a| ≈ 1 g). Mô hình thật lúc đứng yên cho **0%**.

Giải thích từng chi tiết của lần test:
- **"Phải lắc mạnh"**: lắc nhẹ thì |a| không vượt 2.5 g, luật mock không kích hoạt. Lắc mạnh bằng tay dễ vượt 3–5 g.
- **"Rồi để đó thì nó nhận"**: không phải vì để yên, mà vì **độ trễ 1–2 giây** (chờ đai gửi gói 1 giây + backend xử lý). Lắc 1–2 giây rồi dừng,
  đúng lúc dừng thì còi kêu và web đổi trạng thái, nên cảm giác như "để yên mới nhận".

Em đã mô phỏng đúng luồng dữ liệu như backend, mỗi kiểu lắc chạy 30 lần với nhiễu ngẫu nhiên khác nhau:

| Kiểu thử | Mô hình AI thật | Mock 2.5 g |
|---|---|---|
| Lắc tay mạnh (±3 g) liên tục | 0 / 30 | 30 / 30 |
| Lắc mạnh 3 giây rồi để yên | 0 / 30 | 30 / 30 |
| Lắc lên xuống mạnh (tới 4.9 g), có lật mạch, rồi để yên | 0 / 30 | 30 / 30 |
| Lắc mạnh, khựng/đập 5 g, rồi để yên | 0 / 30 | (vượt 2.5 g → báo) |
| Nằm xuống chậm, không va chạm | 0 / 30 | 0 / 30 |
| **Ngã: mất thăng bằng → rơi → va chạm 5 g → nằm** | **30 / 30**, sau va chạm ~0.2 s | 30 / 30 |
| **Ngã nhẹ hơn: va chạm 3 g → nằm** | **25 / 30**, sau va chạm ~1.2 s | 30 / 30 |

→ Mock báo ngã với **bất cứ cú lắc mạnh nào** (dễ báo nhầm khi công nhân chạy, nhảy, va vào đồ vật).
Mô hình thật **bỏ qua lắc tay** và chỉ báo khi có đủ chuỗi rơi → va chạm → yên. Đây là hành vi mong muốn.

### Bật mô hình thật

1. `npm run dev` ở thư mục gốc (đã chạy cả dịch vụ AI), hoặc chạy riêng `ai/service` như [ai/README.md](../ai/README.md).
2. Trong `dashboard/backend/.env` sửa `AI_MOCK=false`, rồi tắt và chạy lại `npm run dev`.
3. Khi backend khởi động sẽ in dòng `🧠 AI: mô hình fall_cnn.onnx ...`. Nếu thấy dòng `⚠ AI_MOCK=true` là vẫn đang ở mock.
   Có thể mở http://localhost:4000/health, mục `ai` cho biết đang dùng gì.

### Test mô hình thật cho đúng

Lắc mạch bằng tay **sẽ không báo ngã**, đó là đúng. Để thử phải tạo ra chuỗi rơi → va chạm → nằm yên:

- **Cách an toàn nhất:** đeo đai, ngã có chủ ý xuống nệm dày (giống cách SisFall thu dữ liệu), rồi nằm yên 2–3 giây.
- **Không cần người ngã:** buộc đai quanh một cái gối / bao cát cỡ thân người, dựng đứng, đẩy cho đổ xuống nệm.
- **Thử báo nhầm:** đeo đai đi bộ, chạy tại chỗ, nhảy, ngồi phịch xuống ghế, cúi nhặt đồ. Các động tác này không được báo.

Lưu ý: mạch rời không có "thân người" nên rơi tự do trên tay rồi đập xuống bàn rất khác một người ngã;
kết quả thử kiểu đó không phản ánh đúng khi đeo thật.

---

## 10. Tóm tắt một dòng cho từng phần

| Phần | Làm gì |
|---|---|
| Dataset | SisFall: 38 người, cảm biến ở thắt lưng, 15 kiểu ngã + 19 hoạt động thường ngày |
| Tiền xử lý | Lọc 44 Hz + lấy mẫu 50 Hz như MPU6050, cắt cửa sổ 3 s, gán nhãn quanh thời điểm va chạm |
| Chuyển trục | Đai gửi trục chip; dịch vụ AI quay về hệ SisFall theo `DEVICE_UP` (đai hiện tại `+z`) |
| Tăng cường | Xoay ngang, lật gương, nghiêng, nhiễu → không phụ thuộc cách xoay mạch trên đai |
| Mô hình | 1D-CNN 61k tham số, ONNX 247 KB, trả xác suất ngã cho mỗi cửa sổ 3 s |
| Kết quả | Người lạ: 99.1% cửa sổ ngã, 373/373 lần ngã, 0 báo nhầm trên 10 316 cửa sổ sinh hoạt |
| Chạy thật | Mỗi giây 1 lần, ≥ 0.8 → Nghi ngã + còi, 15 s không hủy → Báo động |
| Mock | `AI_MOCK=true`: chỉ so |a| > 2.5 g, lắc mạnh là báo. Dùng khi chưa bật dịch vụ AI |

Tái tạo các con số trong tài liệu: `ai/service/test_service.py` (chuyển trục) và `ai/training/analyze_behavior.py` (mục 6 và 9).


---

# PHẦN II. CHI TIẾT KỸ THUẬT (dùng cho báo cáo)

Phần này liệt kê **mọi kỹ thuật** đã dùng, theo đúng thứ tự trong quy trình, kèm thông số chính xác và lý do chọn.
Mọi con số đều lấy từ code và log train thật (`ai/training/*.py`, `ai/models/model_meta.json`), seed ngẫu nhiên cố định = 7.

```
 SisFall 200 Hz ──► [K1] Đổi đơn vị ──► [K2] Xác định hệ trục ──► [K3] Lọc 44 Hz + hạ tần số 50 Hz
      ──► [K4] Phát hiện đỉnh va chạm ──► [K5] Cắt cửa sổ + gán nhãn ──► [K6] Chia tập theo người
      ──► [K7] Tăng cường dữ liệu ──► [K8] Thêm kênh độ lớn + chuẩn hóa z-score ──► [K9] 1D-CNN
      ──► [K10] Hàm mất mát có trọng số ──► [K11] AdamW + OneCycle ──► [K12] Chọn mô hình theo validation
      ──► [K13] Chọn ngưỡng ──► [K14] Đánh giá trên người lạ ──► [K15] Xuất ONNX
      ──► [K16] Dịch vụ suy luận + quay trục ──► [K17] Kiểm chứng (test chuyển trục, ablation, mô phỏng)
```

## K1. Đọc dữ liệu và đổi đơn vị

- Mỗi dòng file: 9 số nguyên ADC. Chỉ dùng cột 1–3 (ADXL345) và 4–6 (ITG3200).
- Công thức của tác giả SisFall: `giá trị = (2 × Dải đo / 2^Độ phân giải) × ADC`.
  - Gia tốc: `ADC × 32 / 8192` (g), dải ±16 g, 13 bit → 1 LSB = 3.9 mg.
  - Con quay: `ADC × 4000 / 65536` (°/s), dải ±2000 °/s, 16 bit → 1 LSB = 0.061 °/s.
- Lọc tên file bằng biểu thức chính quy `^[DF]\d\d_S[AE]\d\d_R\d\d\.txt$` để bỏ file rác `__MACOSX` trong file zip.
- Kết quả: 4 505 file hợp lệ.
- Lý do bỏ MMA8451Q: dải ±8 g bị bão hòa ở cú va chạm mạnh, và đai chỉ có 1 MPU6050 nên chỉ cần 1 gia tốc kế + 1 con quay.

## K2. Xác định hệ trục của SisFall từ dữ liệu

Tài liệu SisFall không ghi hướng lắp, nên hướng trục được suy ra bằng hai phép đo.

**(a) Trục của gia tốc: trung bình trọng lực theo tư thế.**
Khi cảm biến đứng yên, gia tốc kế đo đúng vectơ "lực nâng" ngược trọng lực, độ lớn 1 g, chĩa lên trời.
Lấy trung bình 1/6 đầu file (lúc còn đứng) hoặc 1/6 cuối file (lúc đã nằm sau ngã) trên 23–40 file người trẻ:

| Tư thế | ax | ay | az |
|---|---|---|---|
| Đứng (D01, D15, đầu F01) | ≈ 0 | **−0.98** | −0.13 |
| Nằm sấp (cuối F01) | −0.05 | +0.23 | **−0.84** |
| Nằm ngửa (cuối F02, đầu D14) | ≈ 0 | ≈ 0 | **+0.80…+0.88** |
| Nằm nghiêng (cuối F03) | **−0.71** | +0.07 | +0.12 |

→ +Y chĩa xuống đất, +Z chĩa ra trước bụng. ADXL345 là hệ tay phải nên +X = Y × Z chĩa sang phải người đeo.

**(b) Con quay có cùng hệ trục với gia tốc không?** ADXL345 và ITG3200 là 2 con chip riêng nên có thể lắp lệch trục.
Kiểm tra bằng cách so vận tốc góc đo được với vận tốc góc suy ra từ sự đổi hướng của trọng lực:

```
g(t) = gia tốc lọc thấp 1.5 Hz (≈ hướng trọng lực trong hệ cảm biến)
ω_suy_ra = g × (dg/dt) / |g|²
```

Tính hệ số tương quan giữa từng trục con quay và từng trục ω_suy_ra trên 460 file cúi người / nằm xuống (D12, D14, D15, D16):

```
            ω_suy_ra x   y      z
gyro x      −0.79      −0.04   0.05
gyro y       0.00      −0.60  −0.04
gyro z       0.07       0.05  −0.65
```

Đường chéo lớn, ngoài đường chéo ≈ 0 → **con quay cùng trục với gia tốc**.
Dấu âm đồng đều là do trong hệ cảm biến, trọng lực quay ngược chiều với thân người (`dg/dt = −ω × g`), không phải lệch trục.

## K3. Lọc thông thấp 44 Hz và hạ tần số 200 → 50 Hz

- Mục tiêu: dữ liệu train có **cùng đặc tính tần số** với đai. Firmware đặt MPU6050 `DLPF_CFG = 3` (băng thông ~44 Hz), lấy mẫu nội 200 Hz, ESP32 đọc 1 mẫu mỗi 20 ms.
- Bộ lọc: **Butterworth bậc 2, tần số cắt 44 Hz**, dạng SOS, chạy **nhân quả** (`scipy.signal.sosfilt`, một chiều theo thời gian như phần cứng),
  không dùng `filtfilt` hai chiều vì phần cứng không nhìn trước tương lai được.
- Hạ tần số: **lấy 1 trong 4 mẫu** (decimation), không lấy trung bình, vì ESP32 cũng chỉ đọc 1 giá trị tức thời.
- Pha lấy mẫu (bắt đầu từ mẫu 0, 1, 2 hay 3) chọn ngẫu nhiên cho từng file, mô phỏng việc đai không đồng bộ với chuyển động.

## K4. Phát hiện thời điểm va chạm

- Tính độ lớn gia tốc từng mẫu: `|a| = √(ax² + ay² + az²)`.
- Đỉnh va chạm = mẫu có `|a|` lớn nhất trong file ngã (`argmax`).
- Kiểm tra: trung vị đỉnh của cửa sổ ngã là 5.49 g (10% thấp nhất vẫn ≥ 3.21 g). Cửa sổ sinh hoạt có trung vị 1.29 g,
  nhưng 5% cửa sổ sinh hoạt (chạy bộ, nhảy) vượt 3.83 g. Vì vậy **ngưỡng gia tốc đơn thuần không đủ**, cần mô hình học cả hình dạng tín hiệu.

## K5. Cắt cửa sổ và gán nhãn

| Tham số | Giá trị | Lý do |
|---|---|---|
| Độ dài cửa sổ | 150 mẫu = 3 s ở 50 Hz | Chứa trọn cú ngã (~1–2 s) cùng bối cảnh trước/sau; theo docs/01 |
| Cửa sổ NGÃ | 7 cửa sổ/file, đỉnh đặt ở giây 0.75, 1.00, …, 2.25 (bước 0.25 s) | Khi chạy thật cửa sổ trượt 1 s, luôn có cửa sổ đặt đỉnh trong [1, 2) s; bao rộng thêm 0.25 s mỗi phía |
| Cửa sổ BÌNH THƯỜNG từ Dxx | Trượt bước 50 mẫu (1 s), giống backend | Cùng phân bố với lúc chạy thật |
| Giới hạn | Tối đa 24 cửa sổ/file (chọn ngẫu nhiên) | File 100 s (D01–D04) không lấn át các hoạt động khác |
| Mẫu âm khó | Đoạn trước ngã trong Fxx, kết thúc sớm hơn đỉnh ≥ 1 s, bước 1 s | Đi bộ rồi trượt chân: dạy mô hình không báo trước khi va chạm |
| Loại bỏ | Đoạn nằm sau ngã | Không phải "đang ngã" cũng không phải sinh hoạt: nhãn mơ hồ |

Thống kê sau khi cắt:

| Nhóm | Số cửa sổ |
|---|---|
| NGÃ (F01–F15, ~840 mỗi loại) | 12 585 |
| BÌNH THƯỜNG từ Dxx (D01–D19) | 35 407 |
| BÌNH THƯỜNG từ đoạn trước ngã | 5 565 |
| **Tổng** | **53 557** (tỉ lệ ngã : bình thường ≈ 1 : 3.3) |

## K6. Chia tập theo người (subject-wise split)

| Tập | Người | Cửa sổ | Trong đó NGÃ |
|---|---|---|---|
| Train | SA01–SA15, SE01–SE07 (22 người) | 33 039 | 8 399 |
| Validation | SA16–SA18, SE08–SE10 | 7 591 | 1 575 |
| Test | SA19–SA23, SE11–SE15 | 12 927 | 2 611 |

- Các cửa sổ của cùng một lần thử chồng nhau tới 2.75 s. Nếu chia ngẫu nhiên theo cửa sổ, gần như chắc chắn cùng một cú ngã
  xuất hiện ở cả train và test → điểm cao ảo (rò rỉ dữ liệu, *data leakage*). Chia theo người loại bỏ hoàn toàn việc này.
- SE06 (người cao tuổi duy nhất có dữ liệu ngã) để trong train. Người cao tuổi ở test chỉ có dữ liệu sinh hoạt,
  nên độ nhạy test là trên người trẻ, độ đặc hiệu test là trên cả hai nhóm tuổi.

## K7. Tăng cường dữ liệu (data augmentation)

Áp dụng **mới mỗi lần** một cửa sổ được đưa vào train (online augmentation), chỉ trên tập train.

| # | Kỹ thuật | Công thức / thông số | Mục đích |
|---|---|---|---|
| 1 | Xoay quanh trục đứng (yaw) | θ ~ U(0, 2π), ma trận `R_y(θ)` nhân vào cả gia tốc và con quay | Không phụ thuộc mạch xoay hướng nào trên mặt phẳng ngang |
| 2 | Nghiêng lắp đặt | Trục ngẫu nhiên trong mặt phẳng ngang, góc ~ N(0, 6°) cắt ở ±12°, ma trận Rodrigues | Đai đeo lệch, dán mạch không phẳng |
| 3 | Lật gương trái/phải | 50%: `ax → −ax`, `gy → −gy`, `gz → −gz` | Ngã trái = ngã phải |
| 4 | Biên độ | Nhân gia tốc và con quay với hệ số U(0.94, 1.06), mỗi cửa sổ một hệ số | Sai số độ nhạy giữa các con MPU6050 |
| 5 | Nhiễu trắng | Gia tốc + N(0, 0.01 g), con quay + N(0, 0.5 °/s) | Nhiễu cảm biến |
| 6 | Lệch 0 con quay | + N(0, 1.5 °/s) cố định cho cả cửa sổ | Con quay trôi, hiệu chuẩn chưa chuẩn |
| 7 | Dịch thời gian | Cuộn ±5 mẫu (±0.1 s) | Va chạm không nằm ở vị trí cố định |

**Tại sao lật gương phải đổi dấu con quay khác gia tốc:** gia tốc là vectơ thường, còn vận tốc góc là *giả vectơ*
(định nghĩa theo quy tắc bàn tay phải). Qua phép đối xứng gương M, `ω' = det(M) · M · ω`, với `M = diag(−1, 1, 1)` và `det(M) = −1`,
nên `ω' = (ωx, −ωy, −ωz)`. Nếu đổi dấu con quay giống gia tốc thì dữ liệu lật gương sẽ sai vật lý.

**Tại sao xoay và nghiêng thì con quay biến đổi giống gia tốc:** với phép quay đúng R (det = +1), cả vectơ và giả vectơ đều biến đổi `v' = R·v`.

## K8. Thêm kênh độ lớn và chuẩn hóa

- Thêm 2 kênh tính ngay trong mô hình: `|a| = √(ax²+ay²+az²)` và `|ω| = √(gx²+gy²+gz²)` → 8 kênh.
  Hai kênh này **bất biến với mọi phép quay**, là tín hiệu mạnh nhất cho va chạm mà không phụ thuộc hướng lắp.
- Chuẩn hóa z-score từng kênh: `x' = (x − μ) / σ`. μ, σ tính trên **8 000 cửa sổ train đã qua tăng cường**
  (để kênh ngang có trung bình ≈ 0 đúng như sau khi xoay ngẫu nhiên):

| Kênh | ax | ay | az | gx | gy | gz | \|a\| | \|ω\| |
|---|---|---|---|---|---|---|---|---|
| μ | 0.00 | −0.706 | 0.00 | 0.09 | 0.21 | 0.03 | 1.043 | 35.2 |
| σ | 0.476 | 0.562 | 0.479 | 35.5 | 36.6 | 35.6 | 0.426 | 51.2 |

- μ, σ được **gắn cứng vào đồ thị ONNX** (buffer của mô hình), dịch vụ không phải tự chuẩn hóa → không thể lệch giữa lúc train và lúc chạy.

## K9. Kiến trúc mạng 1D-CNN

Đầu vào `(batch, 150, 6)` → tính thêm 2 kênh, chuẩn hóa, chuyển thành `(batch, 8, 150)`:

| Lớp | Cấu hình | Kích thước ra | Số tham số |
|---|---|---|---|
| Conv1D + BatchNorm + ReLU | 32 bộ lọc, kernel 7, padding 3 | 32 × 150 | 1 824 + 64 |
| MaxPool | kích thước 2 | 32 × 75 | 0 |
| Conv1D + BatchNorm + ReLU | 64 bộ lọc, kernel 5, padding 2 | 64 × 75 | 10 304 + 128 |
| MaxPool | kích thước 2 | 64 × 37 | 0 |
| Conv1D + BatchNorm + ReLU | 64 bộ lọc, kernel 5, padding 2 | 64 × 37 | 20 544 + 128 |
| Conv1D + BatchNorm + ReLU | 96 bộ lọc, kernel 3, padding 1 | 96 × 37 | 18 528 + 192 |
| Global Average + Global Max Pooling | ghép 2 vectơ | 192 | 0 |
| Dropout | p = 0.3 | 192 | 0 |
| Linear + ReLU | 192 → 48 | 48 | 9 264 |
| Linear + Sigmoid | 48 → 1 | 1 | 49 |
| **Tổng** | | | **61 025** |

- **Trường nhìn (receptive field)** của mỗi điểm ở lớp tích chập cuối = 41 mẫu ≈ 0.8 s (đủ chứa pha rơi + va chạm);
  hai lớp gộp toàn cục phía sau kết hợp thông tin của cả 3 giây (trước, trong và sau va chạm).
- **Global Max Pooling:** "chuỗi đặc trưng có xuất hiện ở đâu đó không" → không phụ thuộc vị trí va chạm trong cửa sổ.
  **Global Average Pooling:** mức hoạt động chung của cả 3 giây (phân biệt chạy bộ liên tục với ngã rồi yên).
- BatchNorm giúp train ổn định, Dropout 0.3 chống học thuộc.
- Chọn CNN 1 chiều thay cho LSTM/Transformer vì cửa sổ ngắn, cần nhỏ và nhanh; CNN học tốt các mẫu hình cục bộ như va đập (docs/01 §5).

## K10. Hàm mất mát có trọng số

- Binary Cross-Entropy: `L = −[w·y·log p + (1 − y)·log(1 − p)]`.
- Dữ liệu train lệch lớp (24 640 bình thường : 8 399 ngã), nên cửa sổ ngã nhận trọng số
  `w = 24 640 / 8 399 ≈ 2.93`. Không có trọng số, mô hình dễ nghiêng về "bình thường" và bỏ sót ngã.
- `p` được kẹp trong [1e−6, 1 − 1e−6] để tránh log(0).

## K11. Tối ưu hóa

| Tham số | Giá trị |
|---|---|
| Bộ tối ưu | AdamW, weight decay 1e−3 (điều chuẩn L2 tách rời) |
| Lịch learning rate | OneCycleLR, lr tối đa 3e−3: tăng dần rồi giảm dần theo cosin trong toàn bộ quá trình |
| Batch | 256 cửa sổ, xáo trộn mỗi epoch |
| Số epoch | 30 (~13 phút trên CPU, PyTorch 2.14) |
| Seed | 7 cho PyTorch và NumPy |

## K12. Chọn mô hình theo tập validation (early stopping kiểu giữ bản tốt nhất)

- Sau mỗi epoch đánh giá trên validation ở ngưỡng 0.5, tính **balanced accuracy** = (độ nhạy + độ đặc hiệu) / 2.
- Giữ trọng số của epoch có điểm cao nhất. Bản được giữ đạt trên validation: độ nhạy 100%, độ đặc hiệu 99.97%.

Diễn biến train (trích):

| Epoch | Loss train | Val độ nhạy | Val độ đặc hiệu |
|---|---|---|---|
| 1 | 0.423 | 100% | 97.8% |
| 3 | 0.033 | 100% | 99.7% |
| 10 | 0.011 | 100% | 100% |
| 20 | 0.003 | 100% | 99.8% |
| 30 | 0.002 | 100% | 99.7% |

(Log in làm tròn 3 chữ số.) Loss train vẫn giảm tới epoch 30 nhưng điểm validation dừng ở mức ~99.7–100% từ epoch 3,
→ thêm epoch không cải thiện khả năng tổng quát; cơ chế giữ bản tốt nhất tránh lấy bản bị học thuộc.

## K13. Chọn ngưỡng

- Quy tắc trên validation: **ngưỡng cao nhất** trong {0.30, 0.35, …, 0.95} mà vẫn giữ độ nhạy ≥ 95% → ra 0.95 (`recommended_threshold`).
- Backend dùng `FALL_THRESHOLD = 0.8` (theo thiết kế docs/01). Trên test, 0.5 / 0.8 / 0.95 cho kết quả gần như nhau
  vì đầu ra mô hình phân cực (sát 0 hoặc sát 1), nên giữ 0.8.

## K14. Chỉ số đánh giá

| Chỉ số | Định nghĩa | Ý nghĩa với đai |
|---|---|---|
| Độ nhạy (Sensitivity, Recall) | TP / (TP + FN) trên cửa sổ ngã | Tỉ lệ cửa sổ ngã bị bắt |
| Độ đặc hiệu (Specificity) | TN / (TN + FP) trên cửa sổ bình thường | Tỉ lệ cửa sổ bình thường không bị báo |
| Tỉ lệ phát hiện cú ngã (event recall) | Một lần ngã (1 file) được tính là "bắt được" nếu ít nhất 1 trong 7 cửa sổ của nó vượt ngưỡng | Đúng cách backend báo: chỉ cần 1 cửa sổ |
| Báo nhầm / giờ | FP / số cửa sổ bình thường × 3 600 | Mỗi cửa sổ đại diện 1 s vì backend trượt 1 s |
| Tỉ lệ báo nhầm theo hoạt động | Tỉ lệ cửa sổ vượt ngưỡng trong từng loại D01–D19 và đoạn trước ngã | Tìm hoạt động dễ gây nhầm |

Kết quả trên test (10 người, không ai có mặt trong train/validation):

| Ngưỡng | TP | FN | TN | FP | Độ nhạy | Độ đặc hiệu | Phát hiện cú ngã | Báo nhầm/giờ |
|---|---|---|---|---|---|---|---|---|
| 0.5 | 2 589 | 22 | 10 316 | 0 | 99.16% | 100% | 100% | 0 |
| **0.8** | 2 587 | 24 | 10 316 | 0 | 99.08% | 100% | 100% | 0 |
| 0.95 | 2 583 | 28 | 10 316 | 0 | 98.93% | 100% | 100% | 0 |

Tỉ lệ báo nhầm ở cả 34 nhóm hoạt động (D01–D19 và 15 nhóm "đoạn trước ngã") đều là 0.

Tính theo từng lần ngã (từng file): **373 / 373 lần ngã của 5 người test đều được phát hiện** ở ngưỡng 0.8.

Phân tích 24 cửa sổ bị sót (ngưỡng 0.8):
- 23 / 24 thuộc **F05 – vấp ngã khi đang chạy bộ** (13% trong 175 cửa sổ F05), 1 thuộc F13.
  F05 khó nhất vì trước va chạm là chạy bộ, giống hoạt động D03/D04 vốn cũng có va đập mạnh ở mỗi bước chân.
- Vị trí va chạm trong các cửa sổ bị sót trải đều 1.0 – 2.24 s, không tập trung ở mép.
- Dù vậy cả 25 lần ngã F05 vẫn được phát hiện nhờ các cửa sổ khác của cùng lần ngã.

## K15. Xuất mô hình ONNX

- `torch.onnx.export`, opset 17, trục batch động (có thể đưa nhiều cửa sổ một lúc).
- Đầu vào tên `window` kiểu float32 `(batch, 150, 6)`, đầu ra `fall_probability` `(batch,)`.
- Chuẩn hóa và tính kênh độ lớn nằm trong đồ thị. File 247 KB, chạy bằng ONNX Runtime trên CPU không cần PyTorch.
- `model_meta.json` lưu: tần số, kích thước cửa sổ, thứ tự kênh, đơn vị, hệ trục (`up = [0, −1, 0]`), μ/σ, ngưỡng, toàn bộ kết quả đánh giá.

## K16. Dịch vụ suy luận và phép quay trục

- FastAPI + ONNX Runtime ([ai/service/app.py](../ai/service/app.py)). Kiểm tra đầu vào: đúng 6 kênh, đủ ≥ 150 mẫu (lấy 150 mẫu cuối), không có NaN/∞; sai trả HTTP 422.
- Phép quay từ trục chip sang hệ SisFall dùng **công thức Rodrigues** đưa vectơ "lên trời" của đai `u` về vectơ lên của SisFall `t = (0, −1, 0)`:

```
v = u × t,   c = u · t
R = I + [v]ₓ + [v]ₓ² / (1 + c)          ([v]ₓ là ma trận tích chéo của v)
(trường hợp u = −t: quay 180° quanh một trục vuông góc)
a_SisFall = R · a_chip ,  ω_SisFall = R · ω_chip
```

- Với `DEVICE_UP = +z`: `u = (0, 0, 1)` → `R = [[1,0,0],[0,0,−1],[0,1,0]]`, `det R = +1` (phép quay đúng).
- `DEVICE_UP` nhận `±x/±y/±z` hoặc vectơ số (ví dụ trung bình gia tốc đo được lúc đứng: `-0.11,0.02,0.96`) → dùng được cả khi mạch lắp nghiêng.
- Hai trục ngang không cần khai báo nhờ K7-1 (mô hình bất biến với xoay ngang).

## K17. Kiểm chứng

| Thí nghiệm | Cách làm | Kết quả |
|---|---|---|
| Test chuyển trục ([test_service.py](../ai/service/test_service.py)) | 2 600 cửa sổ test SisFall → xoay ngang ngẫu nhiên → đổi sang trục chip (z lên) → qua đúng hàm của dịch vụ | Độ nhạy 98.8%, đặc hiệu 100% (ngưỡng 0.8). HTTP: ngã → FALL, bình thường → ADL, thiếu mẫu → 422 |
| Khai báo sai trục | Cùng dữ liệu, không quay | Độ nhạy 79.8%, đặc hiệu 98.4% → chứng minh cần `DEVICE_UP` |
| Nối backend thật | `ai.service.js` gọi dịch vụ qua HTTP với cửa sổ ngã, chạy bộ, đứng yên | FALL / ADL / ADL đúng |
| Ablation ([analyze_behavior.py](../ai/training/analyze_behavior.py)) | Xóa từng đặc điểm khỏi 2 611 cửa sổ ngã test | Bỏ va chạm → 12.7%; bỏ đoạn yên sau va chạm → 42.2%; bỏ tư thế nằm → 90.3% |
| Mô phỏng luồng backend | Sinh tín hiệu lắc tay / ngã có mô hình vật lý, trượt cửa sổ 1 s, mỗi kịch bản 30 lần | Lắc tay 0/30; ngã 5 g 30/30 (trễ ~0.2 s), ngã 3 g 25/30 (trễ ~1.2 s); mock 2.5 g báo 30/30 mọi kiểu lắc |

## Tóm tắt kỹ thuật để đưa vào slide

1. **Dữ liệu:** SisFall, 38 người, cảm biến thắt lưng, ADXL345 + ITG3200, 4 505 lần thử.
2. **Tiền xử lý:** đổi đơn vị; lọc Butterworth 44 Hz nhân quả + decimation 200 → 50 Hz mô phỏng MPU6050; cửa sổ 3 s (150 × 6);
   nhãn dựa trên đỉnh |a|, 7 vị trí đỉnh/cú ngã, mẫu âm khó từ đoạn trước ngã; 53 557 cửa sổ.
3. **Hệ trục:** đo từ dữ liệu (Y xuống, Z trước, X phải; con quay cùng trục); lúc chạy quay trục chip về hệ SisFall bằng Rodrigues theo `DEVICE_UP`.
4. **Tăng cường:** xoay ngang 360°, nghiêng ±12°, lật gương (giả vectơ), biên độ, nhiễu, lệch 0 con quay, dịch thời gian.
5. **Mô hình:** 1D-CNN 4 lớp tích chập + Global Avg/Max Pooling, thêm kênh |a|, |ω|, z-score gắn trong mô hình, 61k tham số.
6. **Train:** BCE có trọng số 2.93, AdamW + OneCycle, 30 epoch, giữ bản tốt nhất trên validation.
7. **Đánh giá:** chia theo người; trên 10 người lạ: độ nhạy 99.1% theo cửa sổ, 373/373 lần ngã được phát hiện, độ đặc hiệu 100%, 0 báo nhầm / 10 316 cửa sổ.
8. **Triển khai:** ONNX 247 KB + FastAPI, backend trượt cửa sổ 1 s, ngưỡng 0.8, trễ phát hiện 1–2 s, 15 s chờ hủy.
9. **Giới hạn:** dữ liệu ngã giả lập trên nệm, không có động tác công trường; cần thu dữ liệu thật từ đai để kiểm tra và train bổ sung.
