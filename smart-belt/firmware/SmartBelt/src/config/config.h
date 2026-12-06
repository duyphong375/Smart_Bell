#pragma once
#include <Arduino.h>

// ===================== CẤU HÌNH MẠNG & ĐỊNH DANH =====================
// Nếu có file secrets.h (copy từ secrets.example.h), ưu tiên dùng thông số trong secrets.h
#if __has_include("secrets.h")
  #include "secrets.h"
#endif

#ifndef WIFI_SSID
  #define WIFI_SSID       "SmartBelt_Hotspot" // Tên Wi-Fi Hotspot của laptop (băng tần 2.4 GHz)
#endif
#ifndef WIFI_PASSWORD
  #define WIFI_PASSWORD   "12345678"          // Mật khẩu Hotspot (tối thiểu 8 ký tự)
#endif
#ifndef MQTT_SERVER
  #define MQTT_SERVER     "192.168.137.1"     // IP laptop phát Hotspot (chạy Mosquitto & Backend)
#endif
#ifndef MQTT_PORT
  #define MQTT_PORT       1883
#endif
#ifndef HTTP_PORT
  #define HTTP_PORT       4000
#endif
#ifndef DEVICE_CODE
  #define DEVICE_CODE     "BELT-000001"       // Phải trùng mã đai đã thêm trên web
#endif
#ifndef DEVICE_API_KEY
  #define DEVICE_API_KEY  ""                  // Trùng DEVICE_API_KEY trong backend/.env (trống = không kiểm tra)
#endif
#ifndef WIFI_TX_POWER
  #define WIFI_TX_POWER   WIFI_POWER_17dBm    // Công suất Wi-Fi đủ khỏe, ổn định gói MQTT ~2 KB qua Hotspot
#endif

constexpr uint32_t HTTP_INTERVAL_MS = 5000;

// ===================== CHÂN NỐI PHẦN CỨNG (Sche.SchDoc / PCB3_Final) =====================
#define PIN_SDA         21     // MPU6050 SDA
#define PIN_SCL         22     // MPU6050 SCL
#define PIN_GPS_RX      16     // ESP32 RX2 <- TX của GPS u-blox (NEO-6M / NEO-8M / NEO-M10)
#define PIN_GPS_TX      17     // ESP32 TX2 -> RX của GPS u-blox (NEO-6M / NEO-8M / NEO-M10)
#define GPS_BAUD        38400  // Mặc định chuẩn u-blox NEO-M10 (tự dò sang 9600/115200 nếu mạch khác baud)
#define PIN_BUTTON      0      // Nút SOS/CANCEL (nút BOOT trên ESP32), nối GND
#define PIN_LED         2      // LED onboard

// MAX98357A I2S Amplifier
#define PIN_I2S_BCLK        26
#define PIN_I2S_LRC         27
#define PIN_I2S_DOUT        25
#define I2S_PORT            I2S_NUM_0
#define AUDIO_SAMPLE_RATE   16000
#define AUDIO_BUFFER_FRAMES 256
#define AUDIO_AMPLITUDE     29000 // Biên độ còi 16-bit PCM (tối đa 32767)

// Đo pin (tùy chọn): -1 = chưa nối -> gửi battery: null
#define PIN_BATTERY_ADC  -1
#define BATTERY_DIVIDER  2.0f

// Hướng lắp cảm biến (gửi nguyên trục chip; dịch vụ AI tự quay về hệ SisFall theo DEVICE_UP)
constexpr uint8_t AXIS_MAP[3]  = {0, 1, 2};
constexpr int8_t  AXIS_SIGN[3] = {1, 1, 1};
#define CALIBRATION_PRINT 1
#define GYRO_CALIBRATE    1

// ===================== ĐỘ ƯU TIÊN FREERTOS (số lớn hơn = ưu tiên cao hơn) =====================
// Core 1: Cảm biến thời gian thực & An toàn (không bị nghẽn bởi Wi-Fi/MQTT/HTTP)
#define PRIO_SENSOR_TASK    4 // 50 Hz MPU6050 sampling
#define PRIO_SAFETY_TASK    3 // Nút SOS/CANCEL & LED phản hồi < 10 ms
#define PRIO_GPS_TASK       2 // Đọc UART2 GPS u-blox liên tục

// Core 0: Âm thanh I2S, MQTT & HTTP đồng bộ giờ
#define PRIO_AUDIO_TASK     3 // Còi hú I2S qua DMA
#define PRIO_NETWORK_TASK   2 // Wi-Fi Hotspot + MQTT (ưu tiên event trước data)
#define PRIO_HTTP_TASK      1 // HTTP telemetry 5s + đồng bộ giờ từ Laptop server

// ===================== THÔNG SỐ LẤY MẪU & NÚT BẤM =====================
constexpr uint32_t SAMPLE_PERIOD_MS = 20;      // 50 Hz
constexpr int      BATCH_SIZE       = 50;      // 50 mẫu / 1 giây
constexpr float    ACCEL_LSB_PER_G  = 2048.0f; // ±16 g
constexpr float    GYRO_LSB_PER_DPS = 16.4f;   // ±2000 °/s

constexpr uint32_t DEBOUNCE_MS   = 30;
constexpr uint32_t SOS_HOLD_MS   = 3000;
constexpr uint32_t CANCEL_MAX_MS = 1000;
