# Smart Belt: Đai thông minh AIoT giám sát an toàn công nhân công trình

**Đề tài:** Đai thông minh AIoT giám sát an toàn công nhân công trình: phát hiện té ngã và cảnh báo khẩn cấp.

**Nhóm thực hiện:**

| Họ tên | Lớp |
|---|---|
| Nguyễn Phước Bảo Minh | 23DT2 |
| Vương Anh Minh | 23DT2 |
| Phan Hoàng Long | 23DT4 |

Công nhân đeo đai lưng gắn ESP32, cảm biến gia tốc + con quay (MPU6050) và GPS. Đai gửi dữ liệu liên tục lên server.
Mô hình AI (1D-CNN train trên dataset SisFall) phân tích từng đoạn 3 giây để phát hiện té ngã. Khi nghi ngã, đai bật còi
và cho công nhân 15 giây để tự hủy; quá thời gian thì web điều khiển báo động, hiện vị trí trên bản đồ và số điện thoại người thân.

---

## Mục lục

1. [Tính năng](#1-tính-năng)
2. [Kiến trúc hệ thống](#2-kiến-trúc-hệ-thống)
3. [Cấu trúc thư mục](#3-cấu-trúc-thư-mục)
4. [Cài đặt trên máy mới](#4-cài-đặt-trên-máy-mới)
5. [Cấu hình](#5-cấu-hình)
6. [Chạy hệ thống](#6-chạy-hệ-thống)
7. [Phần cứng và firmware ESP32](#7-phần-cứng-và-firmware-esp32)
8. [Giao thức truyền dữ liệu (MQTT + HTTP)](#8-giao-thức-truyền-dữ-liệu-mqtt--http)
9. [Luồng phát hiện té ngã và cảnh báo](#9-luồng-phát-hiện-té-ngã-và-cảnh-báo)
10. [Phần AI](#10-phần-ai)
11. [Database](#11-database)
12. [Web dashboard](#12-web-dashboard)
13. [Kịch bản demo](#13-kịch-bản-demo)
14. [Xử lý sự cố](#14-xử-lý-sự-cố)
15. [Tài liệu chi tiết](#15-tài-liệu-chi-tiết)

---

## 1. Tính năng

| Nhóm | Tính năng |
|---|---|
| Cảm biến | MPU6050 (gia tốc ±16 g + con quay ±2000 °/s, 50 lần/giây), GPS u-blox NEO-M10 (đa hệ vệ tinh, 38400 baud) |
| Truyền dữ liệu | **MQTT** mỗi 1 giây (dữ liệu cho AI, sự kiện nút bấm, trạng thái online, lệnh điều khiển) và **HTTP POST** mỗi 5 giây, chạy **đồng thời** qua Wi-Fi Laptop Hotspot |
| AI | 1D-CNN train trên SisFall, chạy bằng ONNX Runtime + FastAPI. Trên 10 người chưa từng thấy: 99.1% cửa sổ ngã, 373/373 lần ngã, 0 báo nhầm |
| Cảnh báo | Nghi ngã → còi I2S MAX98357A trên đai + 15 giây chờ hủy → báo động trên web (popup, chuông, vị trí, gọi người thân). Nút SOS giữ 3 giây |
| Điều khiển tải | Server gửi lệnh `BUZZER_ON` / `BUZZER_OFF` / `RESOLVED` xuống đai qua MQTT để phát còi / bíp qua MAX98357A và LED |
| Web | Giao diện giám sát trực tiếp 1 đai (`BELT-000001`, không cần đăng nhập): bản đồ (đường phố / vệ tinh), biểu đồ X/Y/Z 50 Hz, đỉnh gia tốc & xác suất AI, dữ liệu HTTP/MQTT, lịch sử cảnh báo + thống kê + xuất CSV, chế độ tối |
| Lưu trữ | MongoDB Atlas: công nhân, đai, cảnh báo, vị trí cuối, **lịch sử cảm biến ghi rõ nguồn HTTP / MQTT** |
| Độ tin cậy | Last Will phát hiện đai mất kết nối, giữ vị trí cuối khi mất GPS, AI tắt thì tự chuyển về luật ngưỡng 2.5 g |

---

## 2. Kiến trúc hệ thống

```
┌──────────────── ĐAI LƯNG ────────────────┐
│ ESP32 + MPU6050 + GPS NEO-M10 + nút + còi│
└───┬───────────────────────────────┬──────┘
    │ MQTT (1 s): data, event,       │ HTTP POST (5 s)
    │ status  ◄── cmd (còi)          │ /api/telemetry
    ▼                                ▼
┌─────────────┐   MQTT   ┌──────────────────────────────┐  HTTP /predict  ┌────────────────────┐
│  Mosquitto  │ ───────► │ BACKEND Node.js (Express)     │ ──────────────► │ DỊCH VỤ AI          │
│  cổng 1883  │ ◄─────── │ cổng 4000                     │ ◄────────────── │ FastAPI + ONNX      │
└─────────────┘   cmd    │ - trạng thái đai trong RAM    │  xác suất ngã   │ cổng 8000           │
                         │ - cửa sổ 3 s, trượt 1 s       │                 └────────────────────┘
                         │ - máy trạng thái cảnh báo     │
                         └───────┬──────────────┬───────┘
                                 │ Mongoose     │ REST + Socket.IO (realtime)
                                 ▼              ▼
                    ┌────────────────────┐  ┌────────────────────────────┐
                    │ MongoDB Atlas       │  │ WEB React + Vite            │
                    │ users, workers,     │  │ shadcn/ui, Tailwind,        │
                    │ devices, alerts,    │  │ Leaflet; cổng 5173          │
                    │ telemetry           │  └────────────────────────────┘
                    └────────────────────┘
```

| Thành phần | Công nghệ | Thư mục |
|---|---|---|
| Firmware | Arduino C++ cho ESP32, PubSubClient, TinyGPSPlus, HTTPClient, FreeRTOS | `firmware/` |
| MQTT broker | Eclipse Mosquitto 2 (Docker) | `mosquitto/`, `docker-compose.yml` |
| Backend | Node.js, Express, Mongoose, mqtt.js, Socket.IO, JWT | `dashboard/backend/` |
| AI | Python, PyTorch (train), ONNX Runtime + FastAPI (chạy) | `ai/` |
| Web (Frontend) | React 18, Vite, Tailwind 3, shadcn/ui (Radix), Leaflet, Phosphor icons | `dashboard/frontend/` |
| Database | MongoDB Atlas | |

---

## 3. Cấu trúc thư mục

```
smart-belt/
├── package.json            Lệnh chung: npm install (cài tất cả), npm run dev (chạy tất cả)
├── scripts/                setup.js (cài đặt máy mới), setup-ai.js, dev-ai.js, dev-mqtt.js
├── Khoidong/               Bộ script .bat cài đặt, mở Firewall Hotspot, khởi động & tắt trên Windows
├── docker-compose.yml      MQTT broker Mosquitto
├── mosquitto/              Cấu hình Mosquitto
├── firmware/
│   ├── SmartBelt/          Firmware chính của đai (mở SmartBelt.ino)
│   ├── tools/              Sketch phụ: smart_belt_test/, gps_diagnostic/
│   └── README.md           Đấu dây, nạp code, đọc Serial
├── dashboard/
│   ├── package.json        Chạy riêng dashboard (backend + frontend)
│   ├── backend/
│   │   ├── .env.example    Mẫu cấu hình
│   │   └── src/
│   │       ├── server.js   Khởi động Express + Socket.IO + MQTT
│   │       ├── config/     Kết nối MongoDB
│   │       ├── models/     user, worker, device, alert, telemetry
│   │       ├── controllers/ Xử lý REST API
│   │       ├── routes/     Định tuyến /api/...
│   │       ├── middlewares/ Xác thực JWT (web), khoá thiết bị (ESP32 HTTP)
│   │       ├── services/   realtime (RAM), alert (máy trạng thái), ai, telemetry
│   │       ├── mqtt/       Nhận và xử lý MQTT
│   │       ├── socket/     Đẩy dữ liệu realtime cho web
│   │       └── seed.js     Dữ liệu mẫu (⚠ xoá dữ liệu cũ)
│   └── frontend/
│       ├── .env.example
│       └── src/
│           ├── pages/      Giám sát (DashboardPage), Cảnh báo (AlertsPage)
│           ├── components/ Bản đồ, biểu đồ, bảng telemetry HTTP/MQTT, popup báo động, ui/ (shadcn)
│           ├── context/    Realtime (Socket.IO), cảnh báo, giao diện sáng/tối
│           ├── hooks/, services/, lib/
├── ai/
│   ├── models/             fall_cnn.onnx (247 KB) + model_meta.json: có sẵn, không cần train
│   ├── service/app.py      Dịch vụ FastAPI /predict, /health
│   ├── training/           Chuẩn bị dữ liệu SisFall, train, phân tích
│   └── README.md
└── docs/
    ├── 01_phan_tich_sisfall_va_mo_hinh.md
    ├── 02_thiet_ke_he_thong_pipeline.md
    └── 03_ai_giai_thich.md
```

---

## 4. Cài đặt trên máy mới

### 4.1. Cần cài trước

| Phần mềm | Phiên bản | Dùng cho | Ghi chú |
|---|---|---|---|
| [Node.js](https://nodejs.org) | 18 trở lên (khuyên 20 / 22) | backend, web | |
| [Python](https://www.python.org/downloads/) | 3.10 – 3.12 | dịch vụ AI | Khi cài trên Windows, **tick "Add python.exe to PATH"**. Không có Python vẫn chạy được backend + web |
| [Git](https://git-scm.com) | | clone project | |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) **hoặc** [Mosquitto](https://mosquitto.org/download/) | | MQTT broker | Chọn một trong hai |
| [Arduino IDE](https://www.arduino.cc/en/software) 2.x | | nạp firmware | Chỉ máy nạp code cho ESP32 mới cần |

### 4.2. Một lệnh cài tất cả

```bash
git clone <url-repo> smart-belt
cd smart-belt
npm install
```

`npm install` ở thư mục gốc tự chạy [`scripts/setup.js`](scripts/setup.js) (khoảng 1–2 phút):

1. Kiểm tra Node.js.
2. Cài thư viện cho `dashboard/backend/` và `dashboard/frontend/` (theo `package-lock.json`).
3. Tạo `dashboard/backend/.env` và `dashboard/frontend/.env` từ file mẫu nếu chưa có. `JWT_SECRET` được sinh ngẫu nhiên. File `.env` đã có thì **giữ nguyên**.
4. Tạo môi trường Python `ai/.venv` và cài thư viện dịch vụ AI. Tự tìm đúng Python thật, bỏ qua lối tắt Microsoft Store.
5. In danh sách việc còn phải tự làm.

Chạy lại bất cứ lúc nào: `npm run setup`. Chỉ cài lại phần AI: `npm run setup:ai`.

> PowerShell báo lỗi "running scripts is disabled"? Dùng `npm.cmd install`, `npm.cmd run dev`.

### 4.3. Việc còn lại sau khi cài

1. **Mật khẩu database:** mở `dashboard/backend/.env`, thay `<db_password>` trong `MONGODB_URI` bằng mật khẩu MongoDB Atlas của nhóm.
2. **Cho phép IP:** MongoDB Atlas → *Network Access* → *Add IP Address* → thêm IP công khai của máy (hoặc `0.0.0.0/0` khi demo).
3. **MQTT broker:** `npm run mqtt` (tức `docker compose up -d`), hoặc cài Mosquitto và bật với `listener 1883` + `allow_anonymous true` như `mosquitto/mosquitto.conf`.
4. **Tường lửa:** mở cổng **1883** (MQTT) và **4000** (HTTP backend) trên Windows Defender Firewall để ESP32 trong cùng mạng kết nối được.
5. **Dữ liệu mẫu (chỉ khi database trống):** `npm run seed`. ⚠ Lệnh này **xoá toàn bộ** users, workers, devices, alerts rồi tạo lại.
   Cả nhóm dùng chung một database Atlas thì **không** chạy khi đã có dữ liệu thật.

---

## 5. Cấu hình

### 5.1. `dashboard/backend/.env`

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `4000` | Cổng backend (REST, Socket.IO, HTTP telemetry) |
| `MONGODB_URI` | chuỗi Atlas | Chuỗi kết nối MongoDB, thay `<db_password>` |
| `MONGODB_DB` | `smart_belt` | Tên database |
| `DNS_SERVERS` | `8.8.8.8,1.1.1.1` | DNS dùng tra bản ghi SRV của Atlas khi mạng chặn (lỗi `querySrv ECONNREFUSED`) |
| `JWT_SECRET` | ngẫu nhiên | Khoá ký token đăng nhập web |
| `MQTT_URL` | `mqtt://localhost:1883` | Địa chỉ MQTT broker |
| `AI_URL` | `http://localhost:8000` | Địa chỉ dịch vụ AI |
| `AI_MOCK` | `false` | `true` = không dùng mô hình, báo ngã khi gia tốc > 2.5 g (lắc mạnh cũng báo). Dùng khi chưa cài Python |
| `FALL_THRESHOLD` | `0.75` | Xác suất ngã tối thiểu để chuyển "Nghi ngã" |
| `CANCEL_TIMEOUT_SEC` | `15` | Thời gian công nhân được tự hủy trước khi thành báo động |
| `OFFLINE_TIMEOUT_SEC` | `10` | Không nhận dữ liệu bao lâu thì coi đai mất kết nối |
| `DEVICE_API_KEY` | trống | Khoá ESP32 gửi kèm HTTP (`X-Device-Key`). Trống = không kiểm tra |
| `TELEMETRY_TTL_DAYS` | `7` | Số ngày giữ lịch sử cảm biến, sau đó tự xoá |

Sửa `.env` xong phải tắt và chạy lại `npm run dev` (nodemon không tự nhận thay đổi `.env`).

### 5.2. `dashboard/frontend/.env`

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `VITE_API_URL` | `http://localhost:4000` | Địa chỉ backend |
| `VITE_MAP_CENTER` | `16.0738,108.1499` | Tâm bản đồ (ĐHBK Đà Nẵng) khi chưa có đai nào gửi GPS |
| `VITE_SITE_NAME` | `Đại học Bách khoa - Đại học Đà Nẵng` | Tên công trường/đơn vị trên header |

Tên đề tài và nhóm nằm trong [`dashboard/frontend/src/lib/config.js`](dashboard/frontend/src/lib/config.js).

### 5.3. Dịch vụ AI

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `DEVICE_UP` | `+z` | Trục chip chĩa **lên trời** khi đứng thẳng. Đổi cách lắp mạch thì phải đổi biến này (xem [mục 7.4](#74-hướng-lắp-cảm-biến)) |
| `AI_PORT` | `8000` | Cổng dịch vụ |

### 5.4. Firmware (`firmware/SmartBelt/src/config/config.h` hoặc `secrets.h`)

Mở `firmware/SmartBelt/SmartBelt.ino` trong Arduino IDE 2.x, chỉnh trong `src/config/config.h` hoặc copy `secrets.example.h` → `secrets.h` để ghi đè riêng:

| Hằng số | Mặc định (Laptop Hotspot) | Ý nghĩa |
|---|---|---|
| `WIFI_SSID`, `WIFI_PASSWORD` | `SmartBelt_Hotspot` / `12345678` | Trùng Windows Mobile Hotspot **2.4 GHz** (ESP32 không bắt 5 GHz) |
| `MQTT_SERVER` | `192.168.137.1` | IP gateway mặc định của Windows Mobile Hotspot |
| `MQTT_PORT` | `1883` | Cổng Mosquitto |
| `DEVICE_CODE` | `BELT-000001` | Mã đai, phải trùng mã đã thêm trên web |
| `HTTP_PORT` | `4000` | Cổng backend nhận HTTP & đồng bộ giờ khi Hotspot offline |
| `DEVICE_API_KEY` | `""` | Trùng `DEVICE_API_KEY` trong `dashboard/backend/.env` |

---

## 6. Chạy hệ thống (thư mục `Khoidong/` & Laptop Hotspot)

Trên Windows, toàn bộ script `.bat` nằm gọn trong thư mục `Khoidong/`:

| File trong `Khoidong/` | Chức năng |
|---|---|
| `01-cai-dat.bat` | Cài đặt Node.js, `.env`, Python AI và mở Firewall (nếu chạy Admin) |
| `02-khoi-dong.bat` | Kiểm tra Hotspot & khởi động đồng thời MQTT (`1883`), Backend (`4000`), Web (`5173`), AI (`8000`) và mở trình duyệt |
| `03-tat-he-thong.bat` | Dừng toàn bộ dịch vụ Smart Belt (giải phóng cổng `1883`, `4000`, `5173`, `8000`) |
| `04-tao-du-lieu-mau.bat` | Tạo lại dữ liệu mẫu mặc định (`npm run seed`) |

Hoặc chạy bằng lệnh npm:

```bash
npm run dev      # tự bật MQTT Aedes (1883) + backend (4000) + web (5173) + AI (8000), Ctrl+C để tắt
```

| Dịch vụ | Địa chỉ |
|---|---|
| Web | http://localhost:5173 |
| Backend | http://localhost:4000 (kiểm tra: http://localhost:4000/health) |
| AI | http://localhost:8000/health |

Log mỗi phần có nhãn màu `[mqtt]`, `[backend]`, `[frontend]`, `[ai]`. Khi khởi động, backend in rõ đang dùng mô hình AI thật
(`🧠 AI: mô hình fall_cnn.onnx ...`) hay chế độ mock (`⚠ AI_MOCK=true ...`).

### Các lệnh npm ở thư mục gốc

| Lệnh | Việc làm |
|---|---|
| `npm install` | Cài đặt toàn bộ (tự chạy `setup`) |
| `npm run setup` | Chạy lại bước cài đặt |
| `npm run setup:ai` | Chỉ cài lại môi trường Python cho AI |
| `npm run dev` | Chạy MQTT (Aedes) + backend + frontend + AI cùng lúc |
| `npm run dev:mqtt` / `dev:backend` / `dev:frontend` / `dev:ai` | Chạy riêng từng phần |
| `npm run mqtt` | Bật Mosquitto bằng Docker (nếu muốn dùng Docker thay Aedes) |
| `npm run seed` | Tạo dữ liệu mẫu (⚠ xoá dữ liệu cũ) |
| `npm run build` | Build frontend ra `dashboard/frontend/dist` |
| `npm start` | Chạy backend chế độ production |

---

## 7. Phần cứng và firmware ESP32

### 7.1. Linh kiện

| Linh kiện | Vai trò |
|---|---|
| ESP32 DevKit V1 (30 chân) | Vi điều khiển, Wi-Fi |
| MPU6050 (GY-521) | Cảm biến gia tốc 3 trục + con quay 3 trục |
| GPS u-blox NEO-M10 (kèm anten) | Vị trí công nhân (đa hệ vệ tinh, 38400 baud) |
| MAX98357A (Adafruit 3006) + Loa | Khuếch đại I2S phát còi báo động và bíp xác nhận |
| Nút bấm (nút BOOT sẵn trên board) | SOS / hủy báo nhầm |
| Terminal nguồn KF301-2P | Cấp nguồn cho mạch (5V vào VIN / GND) |

### 7.2. Đấu dây (khớp `PCB3_Final.PcbDoc` / `Sche.SchDoc`)

| Module | Chân | ESP32 DevKit V1 |
|---|---|---|
| MPU6050 (GY-521) | VCC / GND | 3V3 / GND |
| | SDA / SCL | GPIO 21 / GPIO 22 |
| GPS u-blox NEO-M10 | VCC / GND | VIN (5V từ KF1) / GND |
| | **TX** / RX | **GPIO 16** (RX2) / GPIO 17 (TX2) |
| MAX98357A (3006) | VDD & SD / GND | 3V3 / GND |
| | DIN / BCLK / LRC | GPIO 25 / GPIO 26 / GPIO 27 |
| Nút SOS | | GPIO 0 (nút BOOT) ↔ GND |
| Đo pin (tuỳ chọn) | cầu phân áp 100k/100k | GPIO 34, đặt `PIN_BATTERY_ADC 34` |

### 7.3. Nạp firmware

1. Arduino IDE → *Boards Manager* → cài **esp32 by Espressif**. Board: **ESP32 Dev Module**.
2. *Library Manager* → cài **PubSubClient** (Nick O'Leary) và **TinyGPSPlus** (Mikal Hart **>= 1.0.3**).
3. Mở `firmware/SmartBelt/SmartBelt.ino`, kiểm tra cấu hình trong `src/config/config.h` hoặc `src/config/secrets.h` ([mục 5.4](#54-firmware-firmwaresmartbeltsrcconfigconfigh-hoặc-secretsh)).
4. Trên web: trang **Đai lưng** → **Thêm đai** với đúng `DEVICE_CODE` (hoặc dùng sẵn `BELT-000001` sau khi seed).
5. Nạp code, mở Serial Monitor **115200**. Để đai nằm yên 2 giây lúc khởi động (hiệu chuẩn con quay).

Serial in mỗi 5 giây:

```
[125s] gửi 118 lô (bỏ 3), 2412 B | đỉnh 1.03 g | GPS 16.079048,108.146972 (7 vệ tinh) | WiFi OK | MQTT OK | HTTP 24 OK, 0 lỗi (mã 201)
```

Nút: **giữ 3 giây** = SOS. **Bấm nhanh** trong 15 giây sau khi còi kêu = hủy báo nhầm.
LED: nháy chậm = chưa kết nối MQTT; chớp ngắn mỗi 3 giây = đang chạy; nháy nhanh = báo động.

Chi tiết và cách chẩn đoán GPS: [`firmware/README.md`](firmware/README.md).

### 7.4. Hướng lắp cảm biến

Firmware gửi nguyên trục của chip. Dịch vụ AI tự quay dữ liệu về hệ trục của SisFall, chỉ cần biết **trục nào của chip chĩa lên trời**.
Đai hiện tại lắp mạch nằm ngang, mặt chip ngửa lên: đứng yên đo được Z ≈ +1 g → `DEVICE_UP=+z` (mặc định).

Đổi cách lắp: đứng thẳng, bấm RESET, đọc dòng `Trung bình gia tốc (trục CHIP)` trên Serial, trục ≈ +1 g là trục chĩa lên.
Khai báo sai trục làm độ nhạy của AI tụt từ 99% xuống khoảng 80%.

---

## 8. Giao thức truyền dữ liệu (MQTT + HTTP)

Cùng một đai dùng **đồng thời** hai giao thức:

| | MQTT | HTTP |
|---|---|---|
| Mục đích | Dữ liệu realtime cho AI, sự kiện, trạng thái, lệnh điều khiển | Gửi dữ liệu cảm biến định kỳ |
| Chu kỳ | 1 giây (50 mẫu) | 5 giây (1 bản tóm tắt JSON) |
| Chiều | 2 chiều | Đai → server |
| Lưu database | Tóm tắt 5 giây → `telemetry` với `source: "mqtt"` | Mỗi gói → `telemetry` với `source: "http"` |

### MQTT topics

| Topic | Chiều | Nội dung |
|---|---|---|
| `smartbelt/{code}/data` | đai → server, mỗi 1 s | `{ ts, battery, gps: {lat, lng} \| null, gpsSats, samples: [[ax, ay, az, gx, gy, gz] × 50] }` |
| `smartbelt/{code}/event` | đai → server | `{ ts, type: "SOS" \| "CANCEL" }` |
| `smartbelt/{code}/status` | đai → server, retain | `{ online: true }`; Last Will `{ online: false }` khi mất điện / mất mạng |
| `smartbelt/{code}/cmd` | server → đai | `BUZZER_ON` / `BUZZER_OFF` / `RESOLVED` |

Đơn vị: gia tốc g, con quay °/s, `ts` là Unix milliseconds (NTP).

### HTTP

```http
POST /api/telemetry HTTP/1.1
Content-Type: application/json
X-Device-Key: <DEVICE_API_KEY, nếu backend có đặt>

{ "code": "BELT-000001", "ts": 1790000000000, "battery": 87, "gps": { "lat": 16.079048, "lng": 108.146972 },
  "gpsSats": 7, "acc": [-0.08, 0.02, 0.97], "gyro": [1.7, 0.9, -0.7], "peakG": 1.02, "samples": 250 }
```

Trả `201` đã lưu, `401` sai khoá, `404` đai chưa đăng ký, `400` thiếu `code`.
Firmware gửi HTTP trong tác vụ FreeRTOS riêng trên nhân 0, nên mạng chậm không làm trễ việc lấy mẫu 50 Hz cho AI.

Toàn bộ REST API và sự kiện Socket.IO: [`docs/02_thiet_ke_he_thong_pipeline.md`](docs/02_thiet_ke_he_thong_pipeline.md) mục 5 và 9.

---

## 9. Luồng phát hiện té ngã và cảnh báo

```
                 AI: xác suất ngã ≥ 0.75                   15 s không bấm hủy
  AN TOÀN ─────────────────────────────► NGHI NGÃ ─────────────────────────► BÁO ĐỘNG
     ▲          (server gửi BUZZER_ON,      │  (còi kêu,                       │ popup + chuông trên web,
     │           còi kêu trên đai)          │   web hiện ô vàng)               │ vị trí, số người thân,
     │                                      │                                  │ lưu cảnh báo
     └──────── công nhân bấm nhanh ─────────┘                                  │
     │         (CANCEL → BUZZER_OFF)                                           │
     └────────────────── giám sát bấm "Đã xử lý" (RESOLVED) ◄──────────────────┘

  Giữ nút 3 giây (SOS) → BÁO ĐỘNG ngay.   Không nhận dữ liệu 10 s / Last Will → MẤT KẾT NỐI.
```

1. Backend gom dữ liệu MQTT thành **cửa sổ 3 giây (150 mẫu)**, trượt mỗi 1 giây, gửi sang dịch vụ AI.
2. AI trả xác suất ngã. Vượt `FALL_THRESHOLD` thì chuyển **Nghi ngã**, gửi `BUZZER_ON` xuống đai.
3. Công nhân có `CANCEL_TIMEOUT_SEC` (15 s) để bấm nút hủy nếu báo nhầm.
4. Không hủy → **Báo động**: lưu cảnh báo, web bật popup đỏ, chuông, bản đồ vị trí (vị trí cuối nếu mất GPS), nút gọi người thân.
5. Giám sát bấm **Đã xử lý** (kèm ghi chú) → server gửi `RESOLVED`, đai về An toàn.

Độ trễ từ lúc va chạm tới "Nghi ngã": thường 1–2 giây.

---

## 10. Phần AI

| | |
|---|---|
| Dataset | [SisFall](https://huggingface.co/datasets/Trupal7/Sisfall_Dataset): 38 người, cảm biến đeo thắt lưng, 15 kiểu ngã + 19 hoạt động thường ngày |
| Tiền xử lý | Lọc 44 Hz và lấy mẫu 50 Hz giống hệt MPU6050 trên đai; cửa sổ 3 s = 150 × 6; 53 557 cửa sổ |
| Mô hình | 1D-CNN 61 025 tham số, file ONNX 247 KB, chạy CPU vài mili giây / cửa sổ |
| Kết quả (10 người không có trong train) | Độ nhạy 99.1% theo cửa sổ, 373/373 lần ngã được phát hiện, 0 báo nhầm trên 10 316 cửa sổ sinh hoạt |
| Dịch vụ | `POST /predict { window: 150 × [ax, ay, az, gx, gy, gz] }` → `{ label, probability, fall_probability }` |

Mô hình đã train sẵn trong `ai/models/`, **không cần train lại** khi cài máy mới.
Lắc mạch bằng tay **không** làm mô hình báo ngã (cần chuỗi rơi → va chạm → nằm yên). Chế độ `AI_MOCK=true` thì lắc mạnh cũng báo.

- Giải thích dễ hiểu và chi tiết kỹ thuật cho báo cáo: [`docs/03_ai_giai_thich.md`](docs/03_ai_giai_thich.md)
- Chạy riêng, train lại: [`ai/README.md`](ai/README.md)

---

## 11. Database

MongoDB Atlas, database `smart_belt`:

| Collection | Nội dung |
|---|---|
| `users` | Tài khoản web (mật khẩu băm bcrypt) |
| `workers` | Công nhân: mã, họ tên, SĐT, tổ đội, SĐT người thân |
| `devices` | Đai: mã, công nhân đang đeo, pin, **vị trí cuối** (`last_lat`, `last_lng`, `last_gps_at`), lần cuối online |
| `alerts` | Cảnh báo: loại (FALL / SOS), trạng thái (PENDING / RESOLVED / CANCELLED), xác suất AI, vị trí, ghi chú xử lý |
| `telemetry` | Lịch sử cảm biến mỗi 5 giây, **`source: "http"` hoặc `"mqtt"`**: gia tốc, con quay, đỉnh gia tốc, GPS, pin. Tự xoá sau 7 ngày |

---

## 12. Web dashboard

Web chạy ở chế độ giám sát trực tiếp 1 đai (`BELT-000001`), không yêu cầu đăng nhập:

| Trang | Nội dung |
|---|---|
| Giám sát | Bản đồ trực tiếp bám theo vị trí, số đo X/Y/Z tức thời, biểu đồ 10 giây & đỉnh gia tốc/AI 60 giây, thử/tắt còi, sửa thông tin người dùng, gọi người thân, bảng **Dữ liệu đã lưu trong database (HTTP POST & MQTT)** |
| Cảnh báo | Thống kê cảnh báo 7/14/30 ngày, lọc theo trạng thái/loại, xuất CSV, xem vị trí và xử lý |

Header luôn hiện tên đề tài, nhóm, trạng thái kết nối server và chuông. Bản đồ chuyển được **Bản đồ / Vệ tinh**.
Giao diện sáng / tối chọn trong menu tài khoản. Trình duyệt chặn âm thanh tới khi bấm vào trang một lần.

---

## 13. Kịch bản demo

1. `npm run mqtt`, `npm run dev`, đăng nhập web.
2. Bật đai: trang Tổng quan chuyển ô công nhân sang **An toàn**, bản đồ hiện vị trí.
3. Trang **Chi tiết đai**: giá trị X/Y/Z và biểu đồ chạy theo thời gian thực. Khung **"Dữ liệu đã lưu trong database"**
   có hai cột **HTTP POST** và **MQTT** cùng "Đang nhận", mỗi 5 giây thêm một bản ghi.
   Mở collection `telemetry` trên MongoDB Atlas để thấy bản ghi của cả hai nguồn.
4. Té ngã (đeo đai ngã xuống nệm, hoặc buộc đai vào gối rồi đẩy đổ): còi kêu, web hiện ô vàng **Nghi ngã**.
5. Bấm nhanh nút trên đai → hủy, còi tắt. Hoặc chờ 15 giây → **Báo động**: popup đỏ, chuông, vị trí, số người thân.
6. Bấm **Đã xử lý** → đai nhận `RESOLVED`, về An toàn.
7. Giữ nút 3 giây → **SOS** báo động ngay. Rút nguồn đai → sau khoảng 10 giây chuyển **Mất kết nối**, bản đồ giữ vị trí cuối.

---

## 14. Xử lý sự cố

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| Backend thoát, log `Could not connect to any servers in your MongoDB Atlas cluster` | IP máy chưa được cho phép: Atlas → Network Access → thêm IP |
| `querySrv ECONNREFUSED` | Mạng không tra được bản ghi SRV: giữ `DNS_SERVERS=8.8.8.8,1.1.1.1` trong `dashboard/backend/.env` |
| Backend báo sai mật khẩu Atlas | Chưa thay `<db_password>` trong `MONGODB_URI` |
| `npm run setup:ai` báo không tìm thấy Python dù đã cài | Lối tắt Microsoft Store che Python thật. Chạy `$env:PYTHON="C:\...\python.exe"; npm.cmd run setup:ai` hoặc tắt *App execution aliases* cho python.exe trong Settings |
| Không có Python | `npm run dev` vẫn chạy backend + frontend; đặt `AI_MOCK=true` trong `dashboard/backend/.env` |
| Lắc mạnh là báo ngã | Đang chạy `AI_MOCK=true`. Đặt `false`, chạy lại, kiểm tra http://localhost:8000/health |
| Web "Khả năng ngã" luôn ≈ 18% khi đứng yên | Dấu hiệu của chế độ mock (mô hình thật cho 0%) |
| Đai không lên web, Serial báo `MQTT lỗi rc=-2` | Sai `MQTT_SERVER` (phải là IP LAN, không phải localhost), Mosquitto chưa chạy, hoặc tường lửa chặn cổng 1883 |
| Serial `HTTP ... lỗi (mã -1)` | Tường lửa chặn cổng 4000 hoặc backend chưa chạy |
| Serial `HTTP ... (mã 404)` / `401` | Mã đai chưa thêm trên web / sai `DEVICE_API_KEY` |
| Web hiện "Đai ... chưa được đăng ký" | Thêm đai trên trang Đai lưng với đúng `DEVICE_CODE` |
| GPS "Chưa có vị trí" | NEO-M10 gần như không bắt được trong nhà: đưa ra ngoài trời, lần đầu mất 1–5 phút. Dùng `firmware/tools/gps_diagnostic` để chẩn đoán |
| `npm ci` lỗi `EPERM` khi chạy setup | Đang chạy `npm run dev`: tắt rồi chạy lại `npm run setup` |
| ESP32 không vào được Wi-Fi | ESP32 chỉ hỗ trợ Wi-Fi 2.4 GHz |

---

## 15. Tài liệu chi tiết

| Tài liệu | Nội dung |
|---|---|
| [`docs/01_phan_tich_sisfall_va_mo_hinh.md`](docs/01_phan_tich_sisfall_va_mo_hinh.md) | Phân tích dataset SisFall, lựa chọn phần cứng và mô hình |
| [`docs/02_thiet_ke_he_thong_pipeline.md`](docs/02_thiet_ke_he_thong_pipeline.md) | Thiết kế hệ thống: MQTT, HTTP, API, database, Socket.IO, máy trạng thái cảnh báo |
| [`docs/03_ai_giai_thich.md`](docs/03_ai_giai_thich.md) | Phần AI: tiền xử lý, chuyển trục, mô hình, kết quả, 17 kỹ thuật cho báo cáo |
| [`ai/README.md`](ai/README.md) | Chạy dịch vụ AI, `DEVICE_UP`, train lại |
| [`firmware/README.md`](firmware/README.md) | Đấu dây, nạp firmware, đọc Serial, hướng lắp |

---

**Dữ liệu:** Sucerquia, López, Vargas-Bonilla (2017). *SisFall: A Fall and Movement Dataset*. Sensors 17(1):198. CC BY 4.0.
