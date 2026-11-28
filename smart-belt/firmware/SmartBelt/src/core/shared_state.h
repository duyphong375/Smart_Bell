#pragma once
#include <Arduino.h>
#include "../config/config.h"

struct SensorBatch {
  uint64_t ts;
  int      battery;
  bool     gpsValid;
  double   lat;
  double   lng;
  int      gpsSats;
  float    peakG;
  float    samples[BATCH_SIZE][6];
};

struct BeltEvent {
  uint64_t ts;
  char     type[8]; // "SOS" hoặc "CANCEL"
};

struct GpsSnapshot {
  bool     hasFix;
  double   lat;
  double   lng;
  int      satsForPayload;
  int      satsUsed;
  int      tracking;
  int      inView;
  int      bestSnr;
  double   hdop;
  bool     dateTimeValid;
  uint16_t year;
  uint8_t  month, day, hour, minute, second, centisecond;
  uint32_t dateTimeUpdatedMs;
  uint32_t charsProcessed;
  uint32_t passedChecksum;
  uint32_t failedChecksum;
  uint32_t currentBaud;
  bool     rawFixRecent;
};

struct HttpSnapshot {
  bool     hasSample;
  uint64_t ts;
  uint32_t tsAtMs;
  float    latest[6];
  float    peakG;
  uint32_t samples;
  int      battery;
  bool     gpsValid;
  double   lat;
  double   lng;
  int      gpsSats;
};

struct NetStats {
  bool     mqttConnected;
  uint32_t batchesSent;
  uint32_t batchesDropped;
  size_t   lastPayloadLen;
  float    lastPeakG;
  uint32_t httpSent;
  uint32_t httpFailed;
  int      httpLastCode;
};

enum OutputMode {
  OUT_IDLE = 0,
  OUT_ALARM,
  OUT_RESOLVED
};

void sharedStateInit();

// Hàng đợi cảm biến (50 mẫu/lô) & sự kiện nút bấm (SOS/CANCEL)
void pushSensorBatch(const SensorBatch& batch);
bool popSensorBatch(SensorBatch& batch);
void discardAllSensorBatches();

void pushBeltEvent(const char* type);
bool popBeltEvent(BeltEvent& ev);

// Ảnh chụp GPS (gpsTask ghi, sensorTask & printStatus đọc)
void        updateGpsSnapshot(const GpsSnapshot& snap);
GpsSnapshot getGpsSnapshot();

// Ảnh chụp HTTP (sensorTask cập nhật mỗi 1s, httpTask lấy mỗi 5s)
void updateHttpSnapshot(const SensorBatch& batch);
bool consumeHttpSnapshot(HttpSnapshot& out);

// Trạng thái âm thanh / LED
void setOutputMode(OutputMode mode, bool resetIfSame = false);
void getOutputState(OutputMode& mode, uint32_t& elapsedMs);

// Thống kê mạng & cờ chẩn đoán
void     setMqttConnected(bool connected);
bool     isMqttConnected();
void     recordMqttBatchSent(size_t payloadLen);
void     recordMqttBatchDropped();
void     recordHttpResult(bool ok, int statusCode);
NetStats getNetStats();

void setGpsEcho(bool enabled);
bool isGpsEcho();

// Đồng hồ Unix ms (NTP / Laptop Backend / GPS / millis fallback)
bool     hasSystemUnixTime();
void     setSystemUnixMs(uint64_t ms);
uint64_t nowUnixMs();
