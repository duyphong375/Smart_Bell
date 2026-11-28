#include "net_http.h"
#include "../config/config.h"
#include "../core/shared_state.h"
#include <WiFi.h>
#include <HTTPClient.h>
#include <stdlib.h>
#include <string.h>

namespace {
  constexpr uint32_t TIME_RESYNC_MS = 3600000UL; // Đồng bộ lại đồng hồ mỗi 1 giờ nếu chạy dài ngày

  uint64_t extractJsonUint64(const char* json, const char* key) {
    char pattern[40];
    snprintf(pattern, sizeof(pattern), "\"%s\"", key);
    const char* p = strstr(json, pattern);
    if (!p) return 0;
    p = strchr(p + strlen(pattern), ':');
    if (!p) return 0;
    p++;
    while (*p == ' ' || *p == '\t') p++;
    if (*p < '0' || *p > '9') return 0;
    return strtoull(p, nullptr, 10);
  }

  bool syncTimeFromBackendHealth(const char* healthUrl) {
    HTTPClient http;
    http.setConnectTimeout(2000);
    http.setTimeout(2000);
    if (!http.begin(healthUrl)) return false;
    int code = http.GET();
    bool synced = false;
    if (code == 200) {
      String resp = http.getString();
      uint64_t ts = extractJsonUint64(resp.c_str(), "timestamp");
      if (ts > 1700000000000ULL) {
        setSystemUnixMs(ts);
        synced = true;
        Serial.printf("🕒 Đã đồng bộ giờ từ Laptop Backend (/health): %llu ms\n", (unsigned long long)ts);
      }
    }
    http.end();
    return synced;
  }
}

void httpTask(void*) {
  char telemetryUrl[96], healthUrl[96], body[512], batteryText[8], gpsText[64];
  snprintf(telemetryUrl, sizeof(telemetryUrl), "http://%s:%d/api/telemetry", MQTT_SERVER, HTTP_PORT);
  snprintf(healthUrl,    sizeof(healthUrl),    "http://%s:%d/health",        MQTT_SERVER, HTTP_PORT);

  uint32_t lastHealthSyncAttempt = 0;
  uint32_t lastTimeSyncedAt      = 0;
  uint32_t lastPostMs            = 0;
  TickType_t wake = xTaskGetTickCount();

  for (;;) {
    vTaskDelayUntil(&wake, pdMS_TO_TICKS(1000));
    if (WiFi.status() != WL_CONNECTED) continue;

    uint32_t now = millis();
    bool needSync = !hasSystemUnixTime() || (lastTimeSyncedAt != 0 && (now - lastTimeSyncedAt >= TIME_RESYNC_MS));
    // Khi Laptop Hotspot không có Internet (NTP chưa chạy), đồng bộ ngay giờ từ /health (và resync mỗi 1 giờ)
    if (needSync && (now - lastHealthSyncAttempt > 5000)) {
      lastHealthSyncAttempt = now;
      if (syncTimeFromBackendHealth(healthUrl)) {
        lastTimeSyncedAt = now;
      }
    }

    if (now - lastPostMs < HTTP_INTERVAL_MS) continue;
    lastPostMs = now;

    HttpSnapshot s;
    if (!consumeHttpSnapshot(s)) continue;

    if (s.battery >= 0) snprintf(batteryText, sizeof(batteryText), "%d", s.battery);
    else strcpy(batteryText, "null");

    if (s.gpsValid) snprintf(gpsText, sizeof(gpsText), "{\"lat\":%.6f,\"lng\":%.6f}", s.lat, s.lng);
    else strcpy(gpsText, "null");

    uint64_t tsNow = s.ts + (uint64_t)(uint32_t)(millis() - s.tsAtMs);
    int n = snprintf(body, sizeof(body),
      "{\"code\":\"%s\",\"ts\":%llu,\"battery\":%s,\"gps\":%s,\"gpsSats\":%d,"
      "\"acc\":[%.3f,%.3f,%.3f],\"gyro\":[%.2f,%.2f,%.2f],\"peakG\":%.3f,\"samples\":%lu}",
      DEVICE_CODE, (unsigned long long)tsNow, batteryText, gpsText, s.gpsSats,
      s.latest[0], s.latest[1], s.latest[2], s.latest[3], s.latest[4], s.latest[5],
      s.peakG, (unsigned long)s.samples);
    if (n <= 0 || n >= (int)sizeof(body)) continue;

    HTTPClient http;
    http.setConnectTimeout(3000);
    http.setTimeout(3000);
    if (!http.begin(telemetryUrl)) {
      recordHttpResult(false, -1);
      continue;
    }
    http.addHeader("Content-Type", "application/json");
    if (DEVICE_API_KEY[0]) http.addHeader("X-Device-Key", DEVICE_API_KEY);

    int code = http.POST((uint8_t*)body, n);
    if ((code == 201 || code == 200) && !hasSystemUnixTime()) {
      String resp = http.getString();
      uint64_t srvTs = extractJsonUint64(resp.c_str(), "server_ts");
      if (srvTs > 1700000000000ULL) {
        setSystemUnixMs(srvTs);
        lastTimeSyncedAt = millis();
        Serial.printf("🕒 Đã đồng bộ giờ từ server_ts: %llu ms\n", (unsigned long long)srvTs);
      }
    }
    http.end();

    recordHttpResult(code == 201 || code == 200, code);
  }
}
