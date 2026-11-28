#include "shared_state.h"
#include <sys/time.h>
#include <string.h>

namespace {
  QueueHandle_t g_batchQueue = nullptr;
  QueueHandle_t g_eventQueue = nullptr;

  portMUX_TYPE g_gpsMux   = portMUX_INITIALIZER_UNLOCKED;
  portMUX_TYPE g_httpMux  = portMUX_INITIALIZER_UNLOCKED;
  portMUX_TYPE g_outMux   = portMUX_INITIALIZER_UNLOCKED;
  portMUX_TYPE g_statsMux = portMUX_INITIALIZER_UNLOCKED;

  GpsSnapshot  g_gpsSnap  = {};
  HttpSnapshot g_httpSnap = {};
  NetStats     g_stats    = {};

  OutputMode g_outMode      = OUT_IDLE;
  uint32_t   g_outModeStart = 0;
  bool       g_warnedNoClk  = false;
  volatile bool g_gpsEcho   = false;

  int64_t daysFromCivil(int y, unsigned m, unsigned d) {
    y -= m <= 2;
    const int64_t era = (y >= 0 ? y : y - 399) / 400;
    const unsigned yoe = (unsigned)(y - era * 400);
    const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
    const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + (int64_t)doe - 719468;
  }
}

void sharedStateInit() {
  if (!g_batchQueue) g_batchQueue = xQueueCreate(2, sizeof(SensorBatch));
  if (!g_eventQueue) g_eventQueue = xQueueCreate(8, sizeof(BeltEvent));
}

void pushSensorBatch(const SensorBatch& batch) {
  portENTER_CRITICAL(&g_statsMux);
  g_stats.lastPeakG = batch.peakG;
  portEXIT_CRITICAL(&g_statsMux);

  if (!g_batchQueue) return;
  if (xQueueSend(g_batchQueue, &batch, 0) != pdTRUE) {
    SensorBatch discarded;
    if (xQueueReceive(g_batchQueue, &discarded, 0) == pdTRUE) {
      xQueueSend(g_batchQueue, &batch, 0);
    }
    recordMqttBatchDropped();
  }
}

bool popSensorBatch(SensorBatch& batch) {
  if (!g_batchQueue) return false;
  return xQueueReceive(g_batchQueue, &batch, 0) == pdTRUE;
}

void discardAllSensorBatches() {
  if (!g_batchQueue) return;
  SensorBatch drop;
  while (xQueueReceive(g_batchQueue, &drop, 0) == pdTRUE) {
    recordMqttBatchDropped();
  }
}

void pushBeltEvent(const char* type) {
  if (!g_eventQueue) return;
  BeltEvent ev = {};
  ev.ts = nowUnixMs();
  strncpy(ev.type, type, sizeof(ev.type) - 1);
  ev.type[sizeof(ev.type) - 1] = '\0';

  if (xQueueSend(g_eventQueue, &ev, 0) != pdTRUE) {
    BeltEvent tmp;
    xQueueReceive(g_eventQueue, &tmp, 0);
    xQueueSend(g_eventQueue, &ev, 0);
  }
}

bool popBeltEvent(BeltEvent& ev) {
  if (!g_eventQueue) return false;
  return xQueueReceive(g_eventQueue, &ev, 0) == pdTRUE;
}

void updateGpsSnapshot(const GpsSnapshot& snap) {
  portENTER_CRITICAL(&g_gpsMux);
  g_gpsSnap = snap;
  portEXIT_CRITICAL(&g_gpsMux);
}

GpsSnapshot getGpsSnapshot() {
  GpsSnapshot snap;
  portENTER_CRITICAL(&g_gpsMux);
  snap = g_gpsSnap;
  portEXIT_CRITICAL(&g_gpsMux);
  return snap;
}

void updateHttpSnapshot(const SensorBatch& batch) {
  uint32_t nowMs = millis();
  portENTER_CRITICAL(&g_httpMux);
  memcpy(g_httpSnap.latest, batch.samples[BATCH_SIZE - 1], sizeof(g_httpSnap.latest));
  g_httpSnap.hasSample = true;
  g_httpSnap.ts        = batch.ts;
  g_httpSnap.tsAtMs    = nowMs;
  if (batch.peakG > g_httpSnap.peakG) g_httpSnap.peakG = batch.peakG;
  g_httpSnap.samples  += BATCH_SIZE;
  g_httpSnap.battery   = batch.battery;
  g_httpSnap.gpsValid  = batch.gpsValid;
  g_httpSnap.lat       = batch.lat;
  g_httpSnap.lng       = batch.lng;
  g_httpSnap.gpsSats   = batch.gpsSats;
  portEXIT_CRITICAL(&g_httpMux);
}

bool consumeHttpSnapshot(HttpSnapshot& out) {
  portENTER_CRITICAL(&g_httpMux);
  if (!g_httpSnap.hasSample) {
    portEXIT_CRITICAL(&g_httpMux);
    return false;
  }
  out = g_httpSnap;
  g_httpSnap.hasSample = false;
  g_httpSnap.peakG     = 0.0f;
  g_httpSnap.samples   = 0;
  portEXIT_CRITICAL(&g_httpMux);
  return true;
}

void setOutputMode(OutputMode mode, bool resetIfSame) {
  bool changed = false;
  portENTER_CRITICAL(&g_outMux);
  if (g_outMode != mode || resetIfSame) {
    g_outMode      = mode;
    g_outModeStart = millis();
    changed        = true;
  }
  portEXIT_CRITICAL(&g_outMux);

  if (!changed) return;
  if (mode == OUT_ALARM) {
    Serial.println("🔊 AUDIO: SIREN ALARM");
  } else if (mode == OUT_RESOLVED) {
    Serial.println("🔊 AUDIO: RESOLVED BEEP");
  } else {
    Serial.println("🔇 AUDIO: SILENT");
  }
}

void getOutputState(OutputMode& mode, uint32_t& elapsedMs) {
  uint32_t now = millis();
  portENTER_CRITICAL(&g_outMux);
  mode      = g_outMode;
  elapsedMs = (now >= g_outModeStart) ? (now - g_outModeStart) : 0;
  portEXIT_CRITICAL(&g_outMux);
}

void setMqttConnected(bool connected) {
  portENTER_CRITICAL(&g_statsMux);
  g_stats.mqttConnected = connected;
  portEXIT_CRITICAL(&g_statsMux);
}

bool isMqttConnected() {
  bool val;
  portENTER_CRITICAL(&g_statsMux);
  val = g_stats.mqttConnected;
  portEXIT_CRITICAL(&g_statsMux);
  return val;
}

void recordMqttBatchSent(size_t payloadLen) {
  portENTER_CRITICAL(&g_statsMux);
  g_stats.batchesSent++;
  g_stats.lastPayloadLen = payloadLen;
  portEXIT_CRITICAL(&g_statsMux);
}

void recordMqttBatchDropped() {
  portENTER_CRITICAL(&g_statsMux);
  g_stats.batchesDropped++;
  portEXIT_CRITICAL(&g_statsMux);
}

void recordHttpResult(bool ok, int statusCode) {
  portENTER_CRITICAL(&g_statsMux);
  g_stats.httpLastCode = statusCode;
  if (ok) g_stats.httpSent++;
  else g_stats.httpFailed++;
  portEXIT_CRITICAL(&g_statsMux);
}

NetStats getNetStats() {
  NetStats copy;
  portENTER_CRITICAL(&g_statsMux);
  copy = g_stats;
  portEXIT_CRITICAL(&g_statsMux);
  return copy;
}

void setGpsEcho(bool enabled) {
  g_gpsEcho = enabled;
}

bool isGpsEcho() {
  return g_gpsEcho;
}

bool hasSystemUnixTime() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  return tv.tv_sec > 1700000000;
}

void setSystemUnixMs(uint64_t ms) {
  if (ms < 1700000000000ULL || ms > 4102444800000ULL) return;
  struct timeval tv;
  tv.tv_sec  = (time_t)(ms / 1000ULL);
  tv.tv_usec = (suseconds_t)((ms % 1000ULL) * 1000ULL);
  settimeofday(&tv, nullptr);
}

uint64_t nowUnixMs() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  if (tv.tv_sec > 1700000000) {
    return (uint64_t)tv.tv_sec * 1000ULL + tv.tv_usec / 1000ULL;
  }

  GpsSnapshot g = getGpsSnapshot();
  uint32_t nowMs = millis();
  if (g.dateTimeValid && g.year >= 2024 && (nowMs - g.dateTimeUpdatedMs) < 5000) {
    int64_t days = daysFromCivil(g.year, g.month, g.day);
    int64_t sec  = days * 86400LL + g.hour * 3600LL + g.minute * 60LL + g.second;
    return (uint64_t)sec * 1000ULL + g.centisecond * 10ULL + (nowMs - g.dateTimeUpdatedMs);
  }

  if (!g_warnedNoClk) {
    Serial.println("⚠ Chưa có giờ NTP/Server/GPS, tạm gửi ts = millis()");
    g_warnedNoClk = true;
  }
  return nowMs;
}
