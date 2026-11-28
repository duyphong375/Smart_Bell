#include "mpu6050_sensor.h"
#include "../config/config.h"
#include "../core/shared_state.h"
#include <Wire.h>
#include <math.h>

namespace {
  uint8_t g_mpuAddr    = 0x68;
  bool    g_mpuOk      = false;
  float   g_gyroBias[3] = {0.0f, 0.0f, 0.0f};

  int16_t readInt16BE() {
    uint8_t hi = Wire.read();
    uint8_t lo = Wire.read();
    return (int16_t)((hi << 8) | lo);
  }

  bool mpuWrite(uint8_t reg, uint8_t val) {
    Wire.beginTransmission(g_mpuAddr);
    Wire.write(reg);
    Wire.write(val);
    return Wire.endTransmission() == 0;
  }

  int mpuReadByte(uint8_t reg) {
    Wire.beginTransmission(g_mpuAddr);
    Wire.write(reg);
    if (Wire.endTransmission(false) != 0) return -1;
    if (Wire.requestFrom((int)g_mpuAddr, 1) != 1) return -1;
    return Wire.read();
  }

  bool mpuInit() {
    const uint8_t addrs[2] = {0x68, 0x69};
    int who = -1;
    for (uint8_t a : addrs) {
      g_mpuAddr = a;
      who = mpuReadByte(0x75);
      if (who >= 0) break;
    }
    if (who < 0) {
      Serial.println("❌ Không thấy MPU6050 trên I2C (0x68/0x69). Kiểm tra SDA=21, SCL=22, 3V3, GND.");
      return false;
    }
    if (who == 0x68) {
      Serial.printf("✅ MPU6050 tại 0x%02X (WHO_AM_I=0x68)\n", g_mpuAddr);
    } else {
      Serial.printf("⚠ Chip tại 0x%02X có WHO_AM_I=0x%02X (clone/MPU6500?) - vẫn thử dùng\n", g_mpuAddr, who);
    }

    bool ok = true;
    ok &= mpuWrite(0x6B, 0x80); // Reset
    delay(100);
    ok &= mpuWrite(0x6B, 0x01); // Clock PLL trục X con quay
    delay(10);
    ok &= mpuWrite(0x1A, 0x03); // DLPF ~44 Hz (chống răng cưa khi lấy 50 Hz)
    ok &= mpuWrite(0x19, 0x04); // Nội bộ 1 kHz / (1+4) = 200 Hz
    ok &= mpuWrite(0x1B, 0x18); // Gyro ±2000 °/s
    ok &= mpuWrite(0x1C, 0x18); // Accel ±16 g
    if (!ok) Serial.println("❌ Ghi cấu hình MPU6050 thất bại");
    return ok;
  }

  bool mpuRead(float out[6]) {
    Wire.beginTransmission(g_mpuAddr);
    Wire.write(0x3B);
    if (Wire.endTransmission(false) != 0) return false;
    if (Wire.requestFrom((int)g_mpuAddr, 14) != 14) return false;

    int16_t raw[7];
    for (int i = 0; i < 7; i++) raw[i] = readInt16BE();

    float acc[3] = { raw[0] / ACCEL_LSB_PER_G, raw[1] / ACCEL_LSB_PER_G, raw[2] / ACCEL_LSB_PER_G };
    float gyr[3] = {
      raw[4] / GYRO_LSB_PER_DPS - g_gyroBias[0],
      raw[5] / GYRO_LSB_PER_DPS - g_gyroBias[1],
      raw[6] / GYRO_LSB_PER_DPS - g_gyroBias[2],
    };
    for (int i = 0; i < 3; i++) {
      out[i]     = AXIS_SIGN[i] * acc[AXIS_MAP[i]];
      out[i + 3] = AXIS_SIGN[i] * gyr[AXIS_MAP[i]];
    }
    return true;
  }

  void mpuCalibrate() {
    Serial.println("📐 Hiệu chuẩn 2 giây - để đai NẰM YÊN...");
    double sa[3] = {0, 0, 0}, sg[3] = {0, 0, 0};
    int n = 0;
    float saveBias[3] = {g_gyroBias[0], g_gyroBias[1], g_gyroBias[2]};
    g_gyroBias[0] = g_gyroBias[1] = g_gyroBias[2] = 0.0f;

    for (int i = 0; i < 100; i++) {
      Wire.beginTransmission(g_mpuAddr);
      Wire.write(0x3B);
      if (Wire.endTransmission(false) == 0 && Wire.requestFrom((int)g_mpuAddr, 14) == 14) {
        int16_t raw[7];
        for (int k = 0; k < 7; k++) raw[k] = readInt16BE();
        for (int k = 0; k < 3; k++) {
          sa[k] += raw[k] / ACCEL_LSB_PER_G;
          sg[k] += raw[k + 4] / GYRO_LSB_PER_DPS;
        }
        n++;
      }
      delay(20);
    }
    if (n == 0) {
      Serial.println("❌ Không đọc được MPU6050 khi hiệu chuẩn");
      return;
    }

#if CALIBRATION_PRINT
    Serial.printf("   Trung bình gia tốc (trục CHIP): X=%.3f g  Y=%.3f g  Z=%.3f g\n", sa[0] / n, sa[1] / n, sa[2] / n);
    Serial.println("   Khai báo DEVICE_UP=+z (hoặc trục ≈ +1 g) cho ai/service.");
#endif

#if GYRO_CALIBRATE
    float g[3] = {(float)(sg[0] / n), (float)(sg[1] / n), (float)(sg[2] / n)};
    if (fabsf(g[0]) < 20 && fabsf(g[1]) < 20 && fabsf(g[2]) < 20) {
      g_gyroBias[0] = g[0]; g_gyroBias[1] = g[1]; g_gyroBias[2] = g[2];
      Serial.printf("   Độ lệch con quay: %.2f %.2f %.2f °/s (đã trừ)\n", g[0], g[1], g[2]);
    } else {
      g_gyroBias[0] = saveBias[0]; g_gyroBias[1] = saveBias[1]; g_gyroBias[2] = saveBias[2];
      Serial.println("   ⚠ Đai bị lắc khi hiệu chuẩn, bỏ qua độ lệch con quay");
    }
#endif
  }
}

int readBatteryPercent() {
#if PIN_BATTERY_ADC >= 0
  uint32_t mv = 0;
  for (int i = 0; i < 8; i++) mv += analogReadMilliVolts(PIN_BATTERY_ADC);
  float v = (mv / 8.0f) / 1000.0f * BATTERY_DIVIDER;
  int pct = (int)((v - 3.3f) / (4.2f - 3.3f) * 100.0f + 0.5f);
  return constrain(pct, 0, 100);
#else
  return -1;
#endif
}

bool mpuSetupAndCalibrate() {
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);
  g_mpuOk = mpuInit();
  if (g_mpuOk) mpuCalibrate();
  return g_mpuOk;
}

void sensorTask(void*) {
  static SensorBatch currentBatch;
  int batchCount = 0;
  uint32_t readErrors = 0;
  uint32_t lastMpuRetry = 0;
  TickType_t wake = xTaskGetTickCount();

  for (;;) {
    vTaskDelayUntil(&wake, pdMS_TO_TICKS(SAMPLE_PERIOD_MS));

    if (!g_mpuOk) {
      if (millis() - lastMpuRetry > 3000) {
        lastMpuRetry = millis();
        g_mpuOk = mpuInit();
        batchCount = 0;
      }
      continue;
    }

    if (!mpuRead(currentBatch.samples[batchCount])) {
      readErrors++;
      if (readErrors % 25 == 1) Serial.println("⚠ Lỗi đọc MPU6050");
      if (readErrors % 25 == 0) g_mpuOk = false;
      continue;
    }
    readErrors = 0;

    if (++batchCount >= BATCH_SIZE) {
      float peak = 0.0f;
      for (int i = 0; i < BATCH_SIZE; i++) {
        float ax = currentBatch.samples[i][0];
        float ay = currentBatch.samples[i][1];
        float az = currentBatch.samples[i][2];
        float s  = sqrtf(ax * ax + ay * ay + az * az);
        if (s > peak) peak = s;
      }

      GpsSnapshot g = getGpsSnapshot();
      currentBatch.ts       = nowUnixMs();
      currentBatch.battery  = readBatteryPercent();
      currentBatch.gpsValid = g.hasFix;
      currentBatch.lat      = g.lat;
      currentBatch.lng      = g.lng;
      currentBatch.gpsSats  = g.satsForPayload;
      currentBatch.peakG    = peak;

      updateHttpSnapshot(currentBatch);
      pushSensorBatch(currentBatch);
      batchCount = 0;
    }
  }
}
