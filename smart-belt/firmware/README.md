# Firmware ESP32 - Smart Belt

| Thư mục / File | Dùng khi |
|---|---|
| `SmartBelt/SmartBelt.ino` | **Đai thật** (mở trực tiếp trong Arduino IDE 2.x, chia module gọn theo thư mục con trong `src/`) |
| `tools/smart_belt_test/smart_belt_test.ino` | Test kết nối Hotspot + MQTT khi chưa gắn cảm biến (gửi dữ liệu giả) |
| `tools/gps_diagnostic/gps_diagnostic.ino` | Chẩn đoán riêng GPS u-blox NEO-M10 (38400 baud, hỗ trợ cầu nối u-center) |

## Cấu trúc thư mục con trong `SmartBelt/`

```
SmartBelt/
├── SmartBelt.ino                   # File mồi bắt buộc của Arduino IDE 2.x (gọi appSetup/appLoop)
├── main.h / main.cpp               # Điểm vào chính: setup FreeRTOS tasks & chẩn đoán Serial
└── src/
    ├── config/
    │   ├── config.h                # Chân PCB, thông số 50 Hz, độ ưu tiên FreeRTOS, cấu hình Hotspot
    │   └── secrets.example.h       # File mẫu (copy thành secrets.h để ghi đè riêng; đã ignore Git)
    ├── core/
    │   └── shared_state.h / .cpp   # Queue, Mutex, Snapshot GPS/HTTP, OutputMode, đồng hồ Unix
    ├── sensors/
    │   ├── mpu6050_sensor.h / .cpp # Driver MPU6050 + sensorTask (Core 1, Priority 4)
    │   └── gps_neom10.h / .cpp     # Driver u-blox NEO-M10 đa hệ + gpsTask (Core 1, Priority 2)
    ├── outputs/
    │   ├── audio_max98357a.h / .cpp# Driver I2S MAX98357A + audioTask (Core 0, Priority 3)
    │   └── safety_io.h / .cpp      # Nút SOS/CANCEL, LED + safetyButtonTask (Core 1, Priority 3)
    └── network/
        ├── net_mqtt.h / .cpp       # Wi-Fi Hotspot, MQTT + Last Will + networkMqttTask (Core 0, Priority 2)
        └── net_http.h / .cpp       # HTTP Telemetry 5s, đồng bộ giờ Backend + httpTask (Core 0, Priority 1)
```

## Cài đặt

1. Arduino IDE → *Boards Manager* → cài **esp32 by Espressif** (2.x hoặc 3.x). Board: **ESP32 Dev Module**.
2. *Library Manager* → cài **PubSubClient** (Nick O'Leary) và **TinyGPSPlus** (Mikal Hart **>= 1.0.3** để giải mã `$GNRMC`/`$GNGGA` của NEO-M10). (Sketch `smart_belt_test` cần thêm **ArduinoJson**).
3. Mở `SmartBelt/SmartBelt.ino`. Để đổi cấu hình **Laptop Hotspot** mà không đụng file chung:
   - Copy `SmartBelt/src/config/secrets.example.h` → `SmartBelt/src/config/secrets.h` (hoặc sửa trực tiếp trong `src/config/config.h`)
   - `WIFI_SSID`, `WIFI_PASSWORD`: trùng với Windows Mobile Hotspot (**băng tần 2.4 GHz**)
   - `MQTT_SERVER`: mặc định `"192.168.137.1"` (IP gateway của Windows Mobile Hotspot)
   - `DEVICE_CODE`: mặc định `"BELT-000001"`, trùng mã đai đã thêm trên web
   - `HTTP_PORT`: cổng backend (mặc định `4000`); đai POST dữ liệu mỗi 5 s tới `http://192.168.137.1:4000/api/telemetry` và tự đồng bộ giờ từ server khi Hotspot không có Internet
   - `DEVICE_API_KEY`: giống `DEVICE_API_KEY` trong `dashboard/backend/.env` (để trống nếu backend không đặt)
4. Chạy `Khoidong/01-cai-dat.bat` bằng **Run as administrator** (lần đầu) để tự mở cổng `1883`, `4000`, `5173` trên Windows Firewall.
5. Nạp code, mở Serial Monitor **115200**.

## Đấu dây theo PCB (`Sche.SchDoc` / `PCB3_Final.PcbDoc`)

| Module | Chân module | ESP32 DevKit V1 |
|---|---|---|
| MPU6050 (GY-521) | VCC / GND | 3V3 / GND |
| | SDA / SCL | GPIO 21 / GPIO 22 |
| | AD0 | để trống (địa chỉ `0x68`) |
| GPS u-blox NEO-M10 | VCC / GND | VIN (5V từ KF1) / GND |
| | **TX** / RX | **GPIO 16** (RX2) / GPIO 17 (TX2) |
| MAX98357A (3006) | VDD & SD / GND | 3V3 / GND |
| | DIN / BCLK / LRC | GPIO 25 / GPIO 26 / GPIO 27 |
| Nút SOS / CANCEL | | GPIO 0 (nút BOOT trên board) ↔ GND |
| Cấp nguồn (`KF1`) | 1 / 2 | VIN / GND |

## Thứ tự độ ưu tiên các luồng FreeRTOS trong `SmartBelt.ino`

- **Core 1 (An toàn & Cảm biến thời gian thực — không bị mạng chặn):**
  1. `sensorTask` (**Priority 4**): đọc MPU6050 đúng 50 Hz (20 ms/mẫu), gom 50 mẫu/lô đẩy vào `batchQueue` và cập nhật `httpSnap`.
  2. `safetyButtonTask` (**Priority 3**): quét nút SOS/CANCEL mỗi 10 ms (giữ >= 3 s = SOS kêu còi ngay tại chỗ; bấm nhanh <= 1 s = CANCEL) và cập nhật LED.
  3. `gpsTask` (**Priority 2**): đọc liên tục UART2 NEO-M10 (38400 baud, tự dò baud), cập nhật `gpsSnap`.
  4. `loop()` (**Priority 1**): xử lý lệnh Serial `'g'` và in chẩn đoán mỗi 5 giây.
- **Core 0 (Âm thanh, Wi-Fi Hotspot & Truyền dữ liệu):**
  1. `audioTask` (**Priority 3**): phát còi hú I2S MAX98357A (1300 ↔ 2300 Hz) hoặc bíp `RESOLVED` qua DMA.
  2. `networkMqttTask` (**Priority 2**): kết nối Hotspot + MQTT, **luôn ưu tiên xả `eventQueue` (SOS/CANCEL) trước `batchQueue` (data)**.
  3. `httpTask` (**Priority 1**): POST `/api/telemetry` mỗi 5 s và tự đồng bộ giờ hệ thống từ `/health` hoặc `server_ts` khi Hotspot không có Internet.

Chân khác thì sửa các `#define PIN_...` ở đầu file.

## Kiểm tra hướng lắp (quan trọng cho AI)

Firmware gửi **nguyên trục của chip**, không cần đổi trục ở đây. Dịch vụ AI tự quay dữ liệu về hệ trục của SisFall,
chỉ cần biết **trục nào của chip chĩa lên trời** khi công nhân đứng thẳng (biến `DEVICE_UP`, mặc định `+z`).

1. Đeo đai, đứng thẳng rồi bấm nút RESET trên ESP32.
2. Serial in ra: `Trung bình gia tốc (trục CHIP): X=… Y=… Z=…`
3. Trục có giá trị ≈ **+1 g** là trục chĩa lên (≈ −1 g là chĩa xuống). Khai báo cho dịch vụ AI:
   Z ≈ +1 g → `DEVICE_UP=+z` (đai hiện tại, mặc định); Y ≈ −1 g → `DEVICE_UP=-y`; ...
   Xem chi tiết ở `ai/README.md` và `docs/03_ai_giai_thich.md` mục 4.

Không chỉnh `AXIS_MAP` / `AXIS_SIGN` để "cho giống SisFall": đổi chỗ trục sai cách sẽ làm chiều quay của con quay bị ngược.

Lúc khởi động firmware đo 2 giây để trừ độ lệch con quay: để đai **nằm yên** hoặc đứng thật yên.

## Đọc Serial Monitor

```
[125s] gửi 118 lô (bỏ 3), 2412 B | đỉnh 1.03 g | GPS có vị trí, 7 vệ tinh | WiFi OK | MQTT OK
```

- **lô**: mỗi lô = 50 mẫu = 1 giây. "bỏ" tăng khi mất MQTT (không tích luỹ dữ liệu cũ).
- **đỉnh**: gia tốc lớn nhất trong giây vừa rồi. Đứng yên ≈ 1.00 g; đập đai xuống bàn sẽ > 2.5 g.
- **GPS chưa fix**: bình thường trong nhà. Ngoài trời lần đầu cần 1–3 phút. Backend giữ vị trí cuối.
- Web (trang Đai lưng, cột *Tín hiệu*) cũng hiện đỉnh gia tốc và khả năng ngã theo thời gian thực.

LED onboard: nháy chậm = chưa kết nối MQTT; chớp ngắn mỗi 3 giây = đang chạy; nháy nhanh = còi báo động.

Nút: **giữ 3 giây** = SOS (còi kêu tại chỗ ngay, kể cả mất mạng; gửi lại khi có mạng). **Bấm nhanh** (dưới 1 giây) = hủy báo nhầm trong 15 giây sau khi còi kêu (khi có mạng sẽ chờ server xác nhận `BUZZER_OFF`; nếu mất MQTT thì tắt còi tại chỗ ngay). Quá 15 giây khi có mạng thì cảnh báo đã gửi lên web, còi kêu tiếp tới khi giám sát bấm "Đã xử lý".

## Ghi chú

- `PubSubClient` chỉ publish QoS 0, nên event SOS/CANCEL gửi QoS 0 (docs ghi QoS 1). Firmware bù lại bằng cách giữ event lúc mất mạng và gửi lại khi kết nối lại.
- `ts` là Unix milliseconds: lấy từ NTP qua WiFi, nếu chưa có thì từ giờ GPS.
- Gói `data` khoảng 2–3 KB, firmware đã `setBufferSize(4608)`.
