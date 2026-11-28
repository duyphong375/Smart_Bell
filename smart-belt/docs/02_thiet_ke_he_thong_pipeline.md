# Thiết kế hệ thống & Pipeline chung — Smart Belt

> File này là **quy ước chung** giữa các phần: **Đai lưng ESP32 / Simulator – MQTT Broker – Backend Node.js – AI FastAPI – Web React**.
> Ai code phần nào (người hay agent) cũng **đọc file này trước** và **không tự đổi** tên topic, tên field, đơn vị, endpoint. Muốn đổi thì sửa file này trước.
> Chi tiết dữ liệu & mô hình AI: xem `01_phan_tich_sisfall_va_mo_hinh.md`.
>
> Định hướng: sản phẩm của nhóm kỹ thuật mạch → **trọng tâm là đai lưng + AI**, web chỉ cần **gọn, rõ, đủ chức năng quản lý và cảnh báo**.

---

## 1. Chức năng hệ thống

| Chức năng | Mô tả |
|---|---|
| Quản lý công nhân | Thêm / sửa / xoá: mã, họ tên, SĐT, tổ đội, SĐT người thân |
| Quản lý đai lưng | Thêm / sửa / xoá đai, xem online/offline, pin |
| **Gán đai cho công nhân** | Chọn công nhân cho đai → khi đai báo ngã biết ngay là ai. Mỗi đai 1 người, mỗi người 1 đai |
| **Bản đồ vị trí** | Hiển thị vị trí các công nhân đang đeo đai, màu theo trạng thái |
| **Cảnh báo** | Té ngã (AI phát hiện) và SOS (công nhân bấm nút) → popup + âm thanh trên web, có vị trí; người giám sát bấm "Đã xử lý" |

Chỉ có **1 loại tài khoản: quản lý (admin)**.

---

## 2. Kiến trúc tổng thể

```
┌───────────────────┐       MQTT        ┌──────────────┐       MQTT       ┌──────────────────────┐
│ Đai lưng ESP32    │ ── data/event ──► │  Mosquitto   │ ───────────────► │   BACKEND Node.js    │
│ MPU6050 + GPS     │ ◄──── cmd ─────── │  (broker)    │ ◄─────────────── │   Express (MVC)      │
│ còi + nút SOS     │                   └──────────────┘                  │                      │
└───────────────────┘                          ▲                          │  gom 150 mẫu ─► AI   │
┌───────────────────┐                          │                          │  xử lý cảnh báo      │
│ Simulator Python  │ ─────────────────────────┘                          │  lưu MongoDB         │
│ (phát lại SisFall)│                                                     └───┬─────────┬────────┘
└───────────────────┘                                            HTTP /predict│         │ REST + Socket.IO
                                                         ┌────────────────────▼──┐  ┌───▼──────────────┐
                                                         │ AI SERVICE (FastAPI)  │  │ WEB React (JS)   │
                                                         │ model 1D-CNN (ONNX)   │  │ + Tailwind       │
                                                         └───────────────────────┘  └──────────────────┘
```

**Nguyên tắc:**
- Đai lưng **chỉ nói chuyện với MQTT broker**. Không cần biết địa chỉ backend.
- **Chỉ backend** gọi AI. Web không gọi AI, không kết nối MQTT.
- AI Service chỉ làm 1 việc: nhận cửa sổ tín hiệu → trả "có ngã hay không".
- **Simulator gửi dữ liệu giống hệt ESP32** → làm web/backend/AI được ngay khi mạch chưa xong, lúc có mạch thật thì thay vào là chạy.

---

## 3. Vì sao dùng MQTT thay vì HTTP?

| | HTTP | **MQTT** ✅ |
|---|---|---|
| Server gửi lệnh xuống đai (bật còi) | Không gửi ngay được, phải chờ đai hỏi | **Gửi ngay** qua topic `cmd` |
| Biết đai mất kết nối | Phải tự đếm thời gian | **Có sẵn "Last Will"**: broker tự báo offline |
| Tốn pin / băng thông | Mở kết nối mới mỗi lần gửi | Giữ 1 kết nối, gói tin nhỏ |
| Chuẩn IoT | Không | **Có**, điểm cộng khi bảo vệ |
| Cài thêm | Không | 1 container Mosquitto |

Backend ↔ AI vẫn dùng **HTTP** (hỏi–đáp đơn giản trong nội bộ).

---

## 4. Quy ước chung (BẮT BUỘC)

| Quy ước | Giá trị |
|---|---|
| Thứ tự kênh cảm biến | `[ax, ay, az, gx, gy, gz]` |
| Đơn vị | gia tốc **g**, con quay **°/s** (không gửi số ADC thô) |
| Tần số lấy mẫu | **50 Hz**, gửi **50 mẫu / 1 giây** |
| Cửa sổ AI | **150 mẫu** (3 giây) |
| Toạ độ | độ thập phân (`lat`, `lng`), ví dụ `15.97530, 108.25310` |
| Thời gian trong JSON | Unix **milliseconds** |
| Tên field JSON | `camelCase`; tên field trong MongoDB `snake_case` (API trả nguyên tên field, `id` là chuỗi ObjectId) |
| Mã đai | `BELT-001`, `BELT-002`… |
| Trạng thái đai (hiển thị) | `NORMAL` (xanh), `FALL_DETECTED` (vàng), `ALERT` (đỏ), `OFFLINE` (xám) |
| Trạng thái cảnh báo | `PENDING` (chưa xử lý), `RESOLVED` (đã xử lý), `CANCELLED` (công nhân tự hủy) |
| Loại cảnh báo | `FALL`, `SOS` |
| Lỗi REST | `{ "message": "Mô tả lỗi" }` + HTTP status (400, 401, 404, 500) |

---

## 5. MQTT (đai lưng ↔ backend)

Broker: **Mosquitto**, cổng `1883`. `{code}` là mã đai, ví dụ `BELT-001`.

| Topic | Chiều | Khi nào | QoS |
|---|---|---|---|
| `smartbelt/{code}/data` | đai → server | mỗi 1 giây | 0 |
| `smartbelt/{code}/event` | đai → server | khi bấm nút | 1 |
| `smartbelt/{code}/status` | đai → server | lúc kết nối + Last Will | 1, retain |
| `smartbelt/{code}/cmd` | server → đai | khi server cần | 1 |

### 5.1. `data` – mỗi giây
```json
{
  "ts": 1758790000000,
  "battery": 87,
  "gps": { "lat": 15.97530, "lng": 108.25310 },
  "gpsSats": 7,
  "samples": [[0.021, -0.982, 0.104, 1.22, -0.51, 0.30], "... đủ 50 mẫu"]
}
```
- `gps` để `null` khi GPS chưa bắt được sóng (trong nhà) → server giữ vị trí cũ.
- `gpsSats` (tuỳ chọn): số vệ tinh đai đang thu được sóng (SNR > 0), để web hiện chất lượng GPS.
- Server ghi vị trí cuối xuống DB (`last_lat`, `last_lng`, `last_gps_at`): mỗi 10 s, sớm hơn khi đai dịch > 5 m, và ngay khi đai offline.
- Làm tròn 3 chữ số thập phân → mỗi gói ~2 KB.

### 5.2. `event` – khi công nhân bấm nút
```json
{ "ts": 1758790000000, "type": "SOS" }
```
`type`: `SOS` (giữ nút ≥ 3 giây) hoặc `CANCEL` (bấm nhanh để hủy báo nhầm).

### 5.3. `status` – online / offline
- Khi kết nối xong: publish `{"online": true}` (retain).
- Khai báo **Last Will** lúc connect: topic `smartbelt/{code}/status`, nội dung `{"online": false}`, retain → mất điện / mất WiFi thì broker tự gửi.

### 5.4. `cmd` – server ra lệnh cho đai
```json
{ "cmd": "BUZZER_ON" }
```
| `cmd` | Đai làm gì |
|---|---|
| `BUZZER_ON` | Còi kêu + LED đỏ nháy (phát hiện ngã, chờ 15 giây để công nhân hủy nếu báo nhầm) |
| `BUZZER_OFF` | Tắt còi |
| `RESOLVED` | Người giám sát đã xử lý → còi kêu 2 tiếng ngắn, LED xanh |

### 5.5. Ghi chú cho nhóm làm mạch (ESP32)
- Thư viện: `PubSubClient` (MQTT), `ArduinoJson`, `TinyGPSPlus`, thư viện MPU6050 bất kỳ.
- ⚠ `PubSubClient` mặc định chỉ gửi gói **256 byte** → **bắt buộc** `client.setBufferSize(4096);`
- MPU6050 cấu hình **±16 g** và **±2000 °/s**, đổi ra g và °/s trước khi gửi.
- Lấy mẫu đúng 50 Hz bằng `millis()` (mỗi 20 ms 1 mẫu), đủ 50 mẫu thì publish.
- **Lắp MPU6050 đúng hướng như SisFall** (xem file 01, mục 2.2).
- Mất WiFi/MQTT → tự kết nối lại; trong lúc đó vẫn cho phép bấm nút SOS kêu còi tại chỗ.

Vòng lặp firmware:
```
setup: WiFi → MQTT connect (kèm Last Will) → publish status online → subscribe cmd
loop:
  mỗi 20 ms: đọc MPU6050 → thêm vào mảng
  đủ 50 mẫu: đọc GPS + pin → publish data → xoá mảng
  nút giữ ≥ 3 s: publish event SOS
  nút bấm nhanh: publish event CANCEL
  client.loop() để nhận cmd → bật/tắt còi, LED
```

### 5.6. Bảo mật (mức giữa kỳ)
Cho phép kết nối không mật khẩu trong mạng LAN lúc demo. Backend **bỏ qua** dữ liệu từ mã đai chưa có trong database. Hướng nâng cấp ghi vào báo cáo: mật khẩu riêng từng đai, TLS.

### 5.7. HTTP song song với MQTT (telemetry mỗi 5 s)

Cùng một đai gửi **đồng thời 2 giao thức**:

| | MQTT | HTTP |
|---|---|---|
| Kênh | `smartbelt/{code}/data` | `POST http://{IP backend}:4000/api/telemetry` |
| Chu kỳ | 1 s, 50 mẫu thô (cho AI realtime) | 5 s, 1 bản tóm tắt JSON |
| Chiều ngược | `event`, `status`, `cmd` (còi) | không |
| Lưu database | backend tóm tắt 5 gói → 1 bản ghi `telemetry` `source: "mqtt"` | mỗi gói → 1 bản ghi `source: "http"` |

Gói HTTP (header `Content-Type: application/json`, `X-Device-Key: <DEVICE_API_KEY>` nếu backend có đặt):

```json
{ "code": "BELT-000001", "ts": 1790000000000, "battery": 87, "gps": { "lat": 16.079048, "lng": 108.146972 },
  "gpsSats": 7, "acc": [-0.08, 0.02, 0.97], "gyro": [1.7, 0.9, -0.7], "peakG": 1.02, "samples": 250 }
```

Trả `201` (đã lưu), `401` sai khoá, `404` đai chưa đăng ký, `400` thiếu `code`.
Firmware gửi HTTP trong **tác vụ FreeRTOS riêng trên nhân 0**, nên HTTP chậm hoặc timeout không làm lỡ nhịp lấy mẫu 50 Hz (nhân 1).

---

## 6. AI Service (FastAPI)

| Method | Path | Mô tả |
|---|---|---|
| GET | `/health` | `{ "status": "ok", "mock": false }` |
| POST | `/predict` | dự đoán 1 cửa sổ |

```json
// request
{ "window": [[0.02, -0.98, 0.10, 1.2, -0.5, 0.3], "... đúng 150 mẫu"] }

// response
{ "label": "FALL", "probability": 0.94 }
```

- Model và thông số chuẩn hoá nằm trong `ai-service/models/`: `fall_cnn.onnx` + `model_meta.json` (mean, std, classes, windowSize). Đổi model chỉ cần thay 2 file này.
- **Chế độ giả `AI_MOCK=true`**: trả `FALL` nếu độ lớn gia tốc vượt 2.5 g. Nhờ vậy backend/web làm được trước khi train xong model.
- **Dịch vụ thật** nằm ở `ai/service/app.py` (mô hình `ai/models/fall_cnn.onnx`, cách chạy trong `ai/README.md`). Đai gửi nguyên trục chip; dịch vụ quay về hệ SisFall theo `DEVICE_UP` (trục chip chĩa lên trời khi đứng thẳng, mặc định `+z`). Trả thêm `fall_probability` ngoài `label`, `probability`.

```
ai-service/
├── app/
│   ├── main.py            # route /health, /predict
│   ├── predictor.py       # load ONNX, chuẩn hoá, dự đoán (hoặc mock)
│   └── preprocessing.py   # copy từ ml/src/preprocessing.py
├── models/  fall_cnn.onnx, model_meta.json
└── requirements.txt       # fastapi, uvicorn, numpy, onnxruntime
```

---

## 7. Database MongoDB Atlas (5 collection)

ODM: **Mongoose** (JavaScript, có sẵn khái niệm Model, hợp với MVC). Kết nối qua `MONGODB_URI` (Atlas) + `MONGODB_DB`.
Kiểu dữ liệu bên dưới giữ dạng bảng để dễ đọc: `INT PK` = `_id` ObjectId (API trả `id` dạng chuỗi), `VARCHAR` = String, `DECIMAL` = Number, `DATETIME` = Date, FK = ObjectId có `ref`.
`worker_id` của devices là unique **khi có giá trị** (partial index), nên nhiều đai chưa gán vẫn hợp lệ. Xoá đai/công nhân **không** xoá lịch sử cảnh báo.

**telemetry** (lịch sử cảm biến, minh chứng 2 giao thức): `device_id` FK, `code`, `source` (`http` | `mqtt`), `device_ts` (giờ trên đai),
`received_at`, `battery`, `lat`, `lng`, `gps_sats`, `acc {x,y,z}` (g), `gyro {x,y,z}` (°/s), `peak_g` (|a| lớn nhất trong 5 s),
`samples` (số mẫu gộp), `fall_probability` (chỉ mqtt). Index `{code, source, received_at}`; TTL tự xoá sau `TELEMETRY_TTL_DAYS` (mặc định 7 ngày).

```
workers 1 ──── 0..1 devices 1 ──── n alerts
```

**`users`** – tài khoản đăng nhập web
| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | INT PK | |
| username | VARCHAR(50) UNIQUE | |
| password_hash | VARCHAR(255) | bcrypt |
| full_name | VARCHAR(100) | |

**`workers`** – công nhân
| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | INT PK | |
| code | VARCHAR(20) UNIQUE | `CN001` |
| full_name | VARCHAR(100) | |
| phone | VARCHAR(20) | |
| team | VARCHAR(100) | tổ đội |
| emergency_phone | VARCHAR(20) | SĐT người thân |
| created_at, updated_at | DATETIME | |

**`devices`** – đai lưng
| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | INT PK | |
| code | VARCHAR(20) UNIQUE | `BELT-001`, trùng `{code}` trong topic MQTT |
| name | VARCHAR(100) | |
| worker_id | INT NULL **UNIQUE**, FK → workers | công nhân đang đeo (NULL = chưa gán). UNIQUE đảm bảo 1 người chỉ đeo 1 đai |
| battery | INT NULL | |
| last_lat, last_lng | DECIMAL(10,7) NULL | vị trí cuối |
| last_seen_at | DATETIME NULL | |
| last_gps_at | DATETIME NULL | lúc nhận vị trí GPS gần nhất (khác last_seen_at: đai online trong nhà nhưng mất GPS) |
| created_at, updated_at | DATETIME | |

**`alerts`** – cảnh báo
| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | INT PK | |
| device_id | INT FK → devices | |
| worker_id | INT NULL FK → workers | người đeo lúc xảy ra |
| type | ENUM('FALL','SOS') | |
| status | ENUM('PENDING','RESOLVED','CANCELLED') | |
| probability | FLOAT NULL | xác suất AI (chỉ FALL) |
| lat, lng | DECIMAL(10,7) NULL | vị trí lúc xảy ra |
| note | VARCHAR(255) NULL | ghi chú khi xử lý |
| created_at | DATETIME | thời điểm xảy ra |
| resolved_at | DATETIME NULL | |

> Không lưu dữ liệu cảm biến thô (quá nhiều). Trạng thái realtime (`NORMAL`/`FALL_DETECTED`/`ALERT`/`OFFLINE`) và bộ đệm 150 mẫu giữ **trong RAM** của backend.

---

## 8. Backend Node.js – MVC

Stack: **Node.js (JavaScript) + Express**, Mongoose, `mqtt`, `socket.io`, `axios`, `jsonwebtoken`, `bcryptjs`, `dotenv`.

### 8.1. Phân lớp

| Lớp | Thư mục | Làm gì |
|---|---|---|
| **Model** | `models/` | Định nghĩa collection bằng Mongoose (`Worker`, `Device`, `Alert`, `User`) |
| **Controller** | `controllers/` | Nhận request, gọi service/model, trả JSON |
| **Route** | `routes/` | Khai báo URL → controller |
| Service | `services/` | Logic dùng chung: gom dữ liệu, gọi AI, xử lý cảnh báo |
| Middleware | `middlewares/` | Kiểm tra đăng nhập (JWT), bắt lỗi |

(View của MVC chính là **JSON trả về** + **giao diện React** bên web.)

Luồng request web: `route → middleware auth → controller → model → MongoDB → trả JSON`
Luồng dữ liệu đai: `mqtt handler → services → gọi AI → lưu alert → Socket.IO báo web → MQTT gửi cmd xuống đai`

### 8.2. Thư mục

```
dashboard/backend/
├── src/
│   ├── server.js              # khởi động Express + Socket.IO + MQTT
│   ├── config/
│   │   └── database.js        # kết nối Mongoose MongoDB
│   ├── models/
│   │   ├── index.js           # gom model (quan hệ = virtual populate)
│   │   ├── plugins.js         # JSON chung: id chuỗi, bỏ _id/__v
│   │   ├── user.model.js
│   │   ├── worker.model.js
│   │   ├── device.model.js
│   │   └── alert.model.js
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── worker.controller.js
│   │   ├── device.controller.js
│   │   ├── alert.controller.js
│   │   └── dashboard.controller.js
│   ├── routes/
│   │   ├── index.js           # gom tất cả dưới /api
│   │   ├── auth.routes.js
│   │   ├── worker.routes.js
│   │   ├── device.routes.js
│   │   ├── alert.routes.js
│   │   └── dashboard.routes.js
│   ├── services/
│   │   ├── ai.service.js      # gọi FastAPI /predict
│   │   ├── realtime.service.js# trạng thái RAM + bộ đệm 150 mẫu mỗi đai
│   │   └── alert.service.js   # xử lý NORMAL → FALL_DETECTED → ALERT
│   ├── mqtt/
│   │   └── mqtt.js            # kết nối broker, subscribe, xử lý tin, gửi cmd
│   ├── socket/
│   │   └── socket.js          # Socket.IO: gửi sự kiện cho web
│   ├── middlewares/
│   │   ├── auth.middleware.js
│   │   └── error.middleware.js
│   └── seed.js                # tạo admin, 5 công nhân, 4 đai (có BELT-XX0H65)
├── .env.example
└── package.json
```

Ví dụ 1 controller mẫu để làm theo:
```js
// controllers/worker.controller.js
const { Worker, Device } = require('../models');

exports.getAll = async (req, res, next) => {
  try {
    const workers = await Worker.find().populate('device');
    res.json(workers);
  } catch (err) { next(err); }
};
```

---

## 9. API cho web

Prefix `/api`, gửi kèm header `Authorization: Bearer <token>` (trừ login).

| Method | Path | Mô tả |
|---|---|---|
| POST | `/auth/login` | `{ username, password }` → `{ token, user }` |
| GET | `/dashboard` | `{ totalWorkers, onlineDevices, totalDevices, pendingAlerts }` |
| GET | `/workers` | danh sách công nhân (kèm đai đang đeo) |
| POST | `/workers` | thêm |
| PUT | `/workers/:id` | sửa |
| DELETE | `/workers/:id` | xoá (tự bỏ gán đai) |
| GET | `/devices` | danh sách đai (kèm công nhân, trạng thái, pin, vị trí) |
| GET | `/devices/discovered` | đai đang gửi MQTT nhưng **chưa có trong database** `[{ code, firstSeen, lastSeen, online, messages }]` |
| POST | `/devices` | thêm `{ code, name }`; `code` tự viết hoa, dạng `BELT-[A-Z0-9]{1,15}`, trùng `DEVICE_CODE` trong firmware |
| PUT | `/devices/:id` | sửa |
| DELETE | `/devices/:id` | xoá (400 nếu đai còn cảnh báo PENDING) |
| PUT | `/devices/:id/assign` | `{ workerId }` gán đai; `{ workerId: null }` bỏ gán |
| GET | `/alerts?status=PENDING` | danh sách cảnh báo (mới nhất trước) |
| PUT | `/alerts/:id/resolve` | `{ note }` đánh dấu đã xử lý → gửi `RESOLVED` xuống đai |
| POST | `/telemetry` | **ESP32 gửi mỗi 5 s**, xác thực bằng `X-Device-Key` (không dùng token người dùng), xem §5.7 |
| GET | `/telemetry?code=&source=http\|mqtt&limit=` | lịch sử cảm biến đã lưu (mới nhất trước) |
| GET | `/telemetry/summary?code=` | mỗi giao thức: `{ total, last_hour, last_at }` |

### Socket.IO (backend → web)

Kết nối phải gửi JWT: `io(API_URL, { auth: { token } })`, không có token sẽ bị từ chối.

| Event | Dữ liệu | Web dùng để |
|---|---|---|
| `device:update` | `{ code, state, battery, lat, lng, workerName, workerId, lastSeen }` | cập nhật bản đồ + danh sách đai (mỗi giây) |
| `device:sensor` | `{ code, samples, label, probability }` gửi **mỗi giây**; `probability` là xác suất của `label`, cả hai = `null` khi AI chưa đủ cửa sổ 150 mẫu | trang chi tiết đai: giá trị X/Y/Z + biểu đồ 10 giây |
| `device:discovered` | danh sách như `GET /devices/discovered` | gợi ý "Thêm đai" khi có đai lạ gửi dữ liệu |
| `alert:new` | cảnh báo đầy đủ (kèm tên, SĐT công nhân, vị trí) | popup + âm thanh |
| `alert:update` | cảnh báo sau khi xử lý / hủy | cập nhật danh sách |
| `telemetry:new` | bản ghi `telemetry` vừa lưu (`source: http` hoặc `mqtt`) | trang chi tiết đai: khung "Dữ liệu đã lưu trong database" |

---

## 10. Xử lý cảnh báo (`services/alert.service.js`)

```
             AI trả FALL, probability ≥ 0.8
  NORMAL ────────────────────────────────► FALL_DETECTED ── gửi cmd BUZZER_ON
    ▲                                         │     │
    │   công nhân bấm CANCEL trong 15 giây     │     │ quá 15 giây không hủy
    └─────────────────────────────────────────┘     ▼
        (lưu alert CANCELLED)                     ALERT ── lưu alert PENDING, gửi web alert:new
    ▲                                                │
    └────────── giám sát bấm "Đã xử lý" trên web ────┘  (alert RESOLVED, cmd RESOLVED)

  Công nhân giữ nút SOS  → ALERT ngay (type SOS)
  status {online:false} hoặc 10 giây không có data → OFFLINE
  (mất kết nối trong lúc FALL_DETECTED: timer 15 giây vẫn chạy → vẫn thành ALERT)
  CANCEL xoá bộ đệm 150 mẫu để cú va chạm vừa hủy không bị phát hiện lại
  SOS khi đai đang ALERT → bỏ qua, không tạo cảnh báo trùng
```

Các con số (0.8 / 15 s / 10 s) để trong `.env` cho dễ chỉnh khi demo.

---

## 11. Web React (JavaScript + Tailwind)

Stack: **Vite + React (JavaScript)**, **TailwindCSS**, `react-router-dom`, `axios`, `socket.io-client`, `react-leaflet` (bản đồ OpenStreetMap, miễn phí), `recharts` (biểu đồ, tuỳ chọn), `react-hot-toast` (thông báo).

### 11.1. Phân lớp đơn giản
| Thư mục | Làm gì | Quy tắc |
|---|---|---|
| `services/` | Gọi API bằng axios, kết nối socket | **Chỉ ở đây** mới gọi axios |
| `hooks/` | Lấy dữ liệu + xử lý cho trang (`useWorkers`, `useDevices`, `useSocket`) | |
| `context/` | Dữ liệu dùng chung: đăng nhập, cảnh báo đang chờ | |
| `pages/` | Từng màn hình | Gọi hook, không gọi axios trực tiếp |
| `components/` | Nút, bảng, modal, thẻ, bản đồ… dùng lại | Chỉ nhận props |

### 11.2. Thư mục
```
dashboard/frontend/src/
├── main.jsx
├── App.jsx                   # router + layout
├── index.css                 # @tailwind base/components/utilities
├── services/
│   ├── api.js                # axios instance, tự gắn token
│   ├── socket.js
│   ├── authService.js
│   ├── workerService.js
│   ├── deviceService.js
│   └── alertService.js
├── hooks/
│   ├── useWorkers.js
│   ├── useDevices.js
│   └── useAlerts.js
├── context/
│   ├── AuthContext.jsx
│   └── AlertContext.jsx       # nghe alert:new → popup + âm thanh ở mọi trang
├── pages/
│   ├── LoginPage.jsx
│   ├── DashboardPage.jsx
│   ├── WorkersPage.jsx
│   ├── DevicesPage.jsx
│   └── AlertsPage.jsx
├── components/
│   ├── Layout.jsx  Sidebar.jsx
│   ├── StatCard.jsx  StatusBadge.jsx  Modal.jsx
│   ├── WorkerForm.jsx  DeviceForm.jsx  AssignModal.jsx
│   ├── LiveMap.jsx            # bản đồ + marker màu theo trạng thái
│   └── AlertPopup.jsx
└── assets/alarm.mp3
```

### 11.3. Màn hình (5 trang)

| Trang | Nội dung |
|---|---|
| **Đăng nhập** | username / password |
| **Tổng quan** (`/`) | 4 thẻ số liệu (công nhân, đai online, đang cảnh báo, tổng đai) + **bản đồ trực tiếp** (marker xanh/vàng/đỏ/xám, bấm vào hiện tên, tổ, SĐT, pin) + danh sách cảnh báo chưa xử lý |
| **Công nhân** (`/workers`) | Bảng: mã, tên, SĐT, tổ, **đai đang đeo**; nút Thêm/Sửa/Xoá (form trong modal); ô tìm kiếm |
| **Đai lưng** (`/devices`) | Bảng: mã, tên, trạng thái (badge màu), pin, **người đeo**, lần cuối online; nút **Gán công nhân** (modal chọn công nhân chưa có đai) / Bỏ gán; Thêm/Sửa/Xoá |
| **Cảnh báo** (`/alerts`) | Bảng: thời gian, loại (Ngã/SOS), công nhân, SĐT người thân, trạng thái; bấm vào 1 dòng → modal có bản đồ vị trí + nút **Đã xử lý** kèm ghi chú; lọc Chưa xử lý / Tất cả |

**Popup cảnh báo toàn cục:** đang ở trang nào cũng vậy, khi có `alert:new` → modal đỏ (tên công nhân, loại, giờ, SĐT người thân, bản đồ nhỏ) + phát `alarm.mp3` cho đến khi bấm "Đã xử lý" hoặc "Đóng".
Trình duyệt chặn tự phát âm thanh → sau khi đăng nhập, người dùng bấm vào trang 1 lần là được.

---

## 12. Simulator (chạy thử không cần mạch)

`simulator/simulate.py` (Python, `paho-mqtt`) – gửi **đúng topic và dữ liệu như ESP32**:
```
python simulate.py --code BELT-001 --scenario demo
```
- Đọc file SisFall → đổi đơn vị → giảm còn 50 Hz (dùng `ml/src/preprocessing.py`) → publish `data` mỗi giây.
- GPS giả: di chuyển ngẫu nhiên quanh VKU Đà Nẵng (`15.9753, 108.2531`).
- `--scenario demo`: đi bộ 20 giây → té ngã → nằm yên.
- Bấm phím `s` gửi SOS, `c` gửi CANCEL. In ra lệnh `cmd` nhận được (ví dụ `🔔 BUZZER_ON`).
- Có Last Will như ESP32 → tắt simulator thì web thấy đai OFFLINE.

---

## 13. Cấu trúc dự án & chạy

```
vku_dut/
├── docs/            # 01 phân tích AI, 02 thiết kế hệ thống
├── ml/              # train model (xem file 01)
├── ai-service/      # FastAPI
├── dashboard/
│   ├── backend/     # Node.js MVC
│   └── frontend/    # React JS + Tailwind
├── simulator/       # Python giả lập đai
├── firmware/        # code ESP32 (Arduino)
├── mosquitto/       # mosquitto.conf
└── docker-compose.yml   # chỉ chạy Mosquitto (database dùng MongoDB Atlas)
```

### `.env.example`
```env
# Backend
PORT=4000
MONGODB_URI=mongodb://baominhtn92_db_user:<db_password>@ac-sg0gdzs-shard-00-00.cbvboei.mongodb.net:27017,ac-sg0gdzs-shard-00-01.cbvboei.mongodb.net:27017,ac-sg0gdzs-shard-00-02.cbvboei.mongodb.net:27017/?ssl=true&replicaSet=atlas-fl6lsr-shard-0&authSource=admin&appName=belt
MONGODB_DB=smart_belt
JWT_SECRET=change_me
MQTT_URL=mqtt://localhost:1883
AI_URL=http://localhost:8000
FALL_THRESHOLD=0.8
CANCEL_TIMEOUT_SEC=15
OFFLINE_TIMEOUT_SEC=10

# AI
AI_MOCK=true

# Web
VITE_API_URL=http://localhost:4000
VITE_MAP_CENTER=16.0738,108.1499
VITE_SITE_NAME=Đại học Bách khoa - Đại học Đà Nẵng
```

### `docker-compose.yml`
```yaml
services:
  mosquitto:
    image: eclipse-mosquitto:2
    ports: ["1883:1883"]
    volumes:
      - ./mosquitto/mosquitto.conf:/mosquitto/config/mosquitto.conf
```
`mosquitto/mosquitto.conf`:
```
listener 1883
allow_anonymous true
```

### Chạy
| Phần | Lệnh | Cổng |
|---|---|---|
| MQTT (MongoDB ở Atlas) | `docker compose up -d` | 1883 |
| AI | `uvicorn app.main:app --reload` | 8000 |
| Backend | `npm run seed` (lần đầu) → `npm run dev` | 4000 |
| Web | `npm run dev` | 5173 |
| Simulator | `python simulate.py --code BELT-001 --scenario demo` | |

Tài khoản mặc định: `admin / admin123`.

> ESP32 thật kết nối tới **IP máy tính chạy Mosquitto** trong cùng WiFi (ví dụ `192.168.1.10:1883`), không dùng `localhost`.

---

## 14. Thứ tự làm & kiểm tra

| Bước | Việc |
|---|---|
| 1 | MongoDB Atlas + Docker Mosquitto; FastAPI chế độ mock; backend: models + seed + login |
| 2 | Backend CRUD công nhân / đai / gán đai; web 4 trang quản lý |
| 3 | Simulator; backend nhận MQTT → gọi AI → cảnh báo → Socket.IO; web bản đồ + popup |
| 4 | Train model thật → thay `fall_cnn.onnx`, tắt mock |
| 5 | ESP32 thật thay simulator (song song với bước 2–4 bên nhóm mạch) |

**Kiểm tra toàn hệ thống:**
1. Web: gán `BELT-001` cho công nhân A.
2. Chạy simulator `--scenario demo`.
3. Bản đồ thấy A màu xanh → khi ngã chuyển **vàng**, simulator in `BUZZER_ON` → sau 15 giây **đỏ**, popup + âm thanh có tên A và vị trí.
4. Bấm "Đã xử lý" → simulator in `RESOLVED`, A về xanh.
5. Tắt simulator → A chuyển xám (OFFLINE).

## 15. Quy tắc khi code (cho người và agent)
1. Đọc file này trước; **không đổi** topic, tên field, đơn vị, thứ tự kênh.
2. Backend: route chỉ khai báo URL; logic ở controller/service; truy vấn DB qua model Mongoose.
3. Web: chỉ `services/` gọi API; trang dùng hook; giao diện dùng class Tailwind, không viết CSS riêng trừ khi cần.
4. Không ghi cứng ngưỡng AI, thời gian chờ, toạ độ bản đồ — để trong `.env`.
5. Mỗi thư mục có `README.md` ngắn: cài gì, chạy lệnh gì.
