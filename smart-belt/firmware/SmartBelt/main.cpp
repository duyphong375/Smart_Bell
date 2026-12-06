/*
 * Smart Belt ESP32 - Điểm vào chính (main.cpp)
 *
 * Phần cứng:
 *   - MCU   : ESP32 DevKit V1 (30 chân)
 *   - IMU   : MPU6050 / GY-521 (I2C: SDA=GPIO21, SCL=GPIO22, ±16 g, ±2000 °/s, 50 Hz)
 *   - GPS   : u-blox NEO-6M / NEO-8M / NEO-M10 (UART2: RX2=GPIO16 <- TX, TX2=GPIO17 -> RX, 9600/38400 baud)
 *   - Audio : MAX98357A I2S Amplifier (BCLK=GPIO26, LRC=GPIO27, DIN=GPIO25)
 *   - Nút   : BOOT (GPIO0, nối GND) — giữ >= 3 s = SOS, bấm nhanh <= 1 s = CANCEL
 *
 * Kiến trúc đa nhiệm FreeRTOS theo thứ tự độ ưu tiên:
 *   [Core 1 - An toàn & Cảm biến thời gian thực]
 *     1. Priority 4 - sensorTask       (src/sensors/mpu6050_sensor)
 *     2. Priority 3 - safetyButtonTask (src/outputs/safety_io)
 *     3. Priority 2 - gpsTask          (src/sensors/gps_neom10)
 *     4. Priority 1 - appLoop()        (Serial diagnostics)
 *   [Core 0 - Âm thanh, Wi-Fi Hotspot & Truyền dữ liệu]
 *     1. Priority 3 - audioTask        (src/outputs/audio_max98357a)
 *     2. Priority 2 - networkMqttTask  (src/network/net_mqtt)
 *     3. Priority 1 - httpTask         (src/network/net_http)
 */

#include "main.h"
#include <WiFi.h>
#include "src/config/config.h"
#include "src/core/shared_state.h"
#include "src/sensors/mpu6050_sensor.h"
#include "src/sensors/gps_neom10.h"
#include "src/outputs/audio_max98357a.h"
#include "src/outputs/safety_io.h"
#include "src/network/net_mqtt.h"
#include "src/network/net_http.h"

namespace {
  void handleSerialCommands() {
    while (Serial.available()) {
      char c = (char)Serial.read();
      if (c == 'g' || c == 'G') {
        bool next = !isGpsEcho();
        setGpsEcho(next);
        Serial.printf("\n--- In NMEA thô: %s ---\n", next ? "BẬT (gõ g để tắt)" : "TẮT");
      }
    }
  }

  void printStatus() {
    static uint32_t last = 0, lastHint = 0;
    if (millis() - last < 5000) return;
    last = millis();

    GpsSnapshot g = getGpsSnapshot();
    NetStats    s = getNetStats();

    char gpsText[112];
    if (g.charsProcessed < 10) {
      snprintf(gpsText, sizeof(gpsText), "KHÔNG có dữ liệu");
    } else if (g.passedChecksum == 0) {
      snprintf(gpsText, sizeof(gpsText), "dữ liệu lỗi ở %lu baud (%lu câu hỏng)",
               (unsigned long)g.currentBaud, (unsigned long)g.failedChecksum);
    } else if (g.hasFix) {
      snprintf(gpsText, sizeof(gpsText), "%.6f,%.6f (%d dùng/%d thu, HDOP %.1f)",
               g.lat, g.lng, g.satsUsed, g.tracking, g.hdop);
    } else {
      snprintf(gpsText, sizeof(gpsText), "chưa fix, thu %d/%d vệ tinh (mạnh nhất %d dB)",
               g.tracking, g.inView, g.bestSnr);
    }

    Serial.printf("[%lus] gửi %lu lô (bỏ %lu), %u B | đỉnh %.2f g | GPS %s | WiFi %s | MQTT %s | HTTP %lu OK, %lu lỗi (mã %d)\n",
      (unsigned long)(millis() / 1000),
      (unsigned long)s.batchesSent, (unsigned long)s.batchesDropped, (unsigned)s.lastPayloadLen,
      s.lastPeakG, gpsText,
      WiFi.status() == WL_CONNECTED ? "OK" : "mất",
      s.mqttConnected ? "OK" : "mất",
      (unsigned long)s.httpSent, (unsigned long)s.httpFailed, s.httpLastCode);

    if (g.hasFix || millis() - lastHint < 30000 || millis() < 10000) return;
    lastHint = millis();
    if (g.charsProcessed < 10) {
      Serial.println("   ⚠ GPS: không nhận byte nào. Kiểm tra TX GPS -> GPIO16, RX -> GPIO17, GND chung, VCC.");
    } else if (g.passedChecksum == 0) {
      Serial.println("   ⚠ GPS: toàn rác -> đang tự dò baud (9600/38400/115200); gõ 'g' để xem NMEA thô.");
    } else if (g.rawFixRecent) {
      Serial.println("   ⚠ GPS: module đã fix nhưng TinyGPSPlus không đọc được -> cập nhật TinyGPSPlus >= 1.0.3!");
    } else if (g.tracking == 0) {
      Serial.println("   ⚠ GPS: chưa thu sóng vệ tinh. Đưa anten ra ngoài trời/sát cửa sổ, mặt gốm hướng lên trời.");
    } else {
      Serial.printf("   ⏳ GPS: thu %d vệ tinh, mạnh nhất %d dB. Cần >= 4 vệ tinh ổn định.\n", g.tracking, g.bestSnr);
    }
  }
}

void appSetup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n====================================================");
  Serial.printf("  Smart Belt %s (GPS u-blox + MAX98357A + Hotspot)\n", DEVICE_CODE);
  Serial.println("====================================================");

  sharedStateInit();
  safetyIoSetup();

  if (audioSetup()) {
    xTaskCreatePinnedToCore(audioTask, "audio", 4096, nullptr, PRIO_AUDIO_TASK, nullptr, 0);
  }

  gpsSetup();
  mpuSetupAndCalibrate();
  networkSetup();
  gpsFlushRx();

  xTaskCreatePinnedToCore(sensorTask,       "sensor",  4096, nullptr, PRIO_SENSOR_TASK,  nullptr, 1);
  xTaskCreatePinnedToCore(safetyButtonTask, "safety",  3072, nullptr, PRIO_SAFETY_TASK,  nullptr, 1);
  xTaskCreatePinnedToCore(gpsTask,          "gps",     4096, nullptr, PRIO_GPS_TASK,     nullptr, 1);
  xTaskCreatePinnedToCore(networkMqttTask,  "netMqtt", 6144, nullptr, PRIO_NETWORK_TASK, nullptr, 0);
  xTaskCreatePinnedToCore(httpTask,         "http",    6144, nullptr, PRIO_HTTP_TASK,    nullptr, 0);

  Serial.println("✅ Hệ thống đa nhiệm sẵn sàng: 50 Hz (P4) | SOS/LED (P3) | GPS (P2) | Audio (C0-P3) | MQTT (C0-P2) | HTTP+Sync (C0-P1).");
}

void appLoop() {
  handleSerialCommands();
  printStatus();
  vTaskDelay(pdMS_TO_TICKS(50));
}
