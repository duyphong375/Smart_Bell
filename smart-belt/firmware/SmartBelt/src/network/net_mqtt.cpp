#include "net_mqtt.h"
#include "../config/config.h"
#include "../core/shared_state.h"
#include <WiFi.h>
#include <PubSubClient.h>
#include <time.h>
#include <stdarg.h>
#include <string.h>

namespace {
  WiFiClient   g_wifiClient;
  PubSubClient g_mqtt(g_wifiClient);

  char g_topicData[48];
  char g_topicEvent[48];
  char g_topicStatus[48];
  char g_topicCmd[48];
  char g_mqttPayload[4096];

  void onMqttMessage(char* topic, byte* data, unsigned int length) {
    (void)topic;
    char msg[96];
    unsigned int n = length < sizeof(msg) - 1 ? length : sizeof(msg) - 1;
    memcpy(msg, data, n);
    msg[n] = '\0';
    Serial.printf("📩 CMD: %s\n", msg);

    if (strstr(msg, "\"BUZZER_ON\"")) {
      setOutputMode(OUT_ALARM);
      Serial.println("🔔 Phát hiện ngã: còi kêu. Bấm nhanh nút trong 15 giây nếu báo nhầm.");
    } else if (strstr(msg, "\"BUZZER_OFF\"")) {
      setOutputMode(OUT_IDLE);
      Serial.println("🔕 Tắt còi");
    } else if (strstr(msg, "\"RESOLVED\"")) {
      setOutputMode(OUT_RESOLVED, true);
      Serial.println("✅ Giám sát đã xử lý");
    }
  }

  bool appendf(size_t& pos, const char* fmt, ...) {
    if (pos >= sizeof(g_mqttPayload)) return false;
    va_list args;
    va_start(args, fmt);
    int n = vsnprintf(g_mqttPayload + pos, sizeof(g_mqttPayload) - pos, fmt, args);
    va_end(args);
    if (n < 0 || (size_t)n >= sizeof(g_mqttPayload) - pos) return false;
    pos += (size_t)n;
    return true;
  }

  bool publishBatchMqtt(const SensorBatch& b) {
    size_t pos = 0;
    bool ok = appendf(pos, "{\"ts\":%llu,", (unsigned long long)b.ts);
    ok = ok && (b.battery >= 0 ? appendf(pos, "\"battery\":%d,", b.battery) : appendf(pos, "\"battery\":null,"));
    if (b.gpsValid) {
      ok = ok && appendf(pos, "\"gps\":{\"lat\":%.6f,\"lng\":%.6f},", b.lat, b.lng);
    } else {
      ok = ok && appendf(pos, "\"gps\":null,");
    }
    ok = ok && appendf(pos, "\"gpsSats\":%d,\"samples\":[", b.gpsSats);
    for (int i = 0; ok && i < BATCH_SIZE; i++) {
      const float* s = b.samples[i];
      ok = appendf(pos, "%s[%.3f,%.3f,%.3f,%.2f,%.2f,%.2f]", i ? "," : "", s[0], s[1], s[2], s[3], s[4], s[5]);
    }
    ok = ok && appendf(pos, "]}");

    if (!ok) {
      Serial.println("❌ Gói MQTT vượt 4096 byte, bỏ qua");
      return false;
    }

    if (g_mqtt.publish(g_topicData, (const uint8_t*)g_mqttPayload, pos, false)) {
      recordMqttBatchSent(pos);
      return true;
    }
    return false;
  }

  void stashEvent(char* pendingEvent, size_t cap, uint64_t& pendingTs, const BeltEvent& ev) {
    if (strcmp(ev.type, "SOS") == 0 || strcmp(pendingEvent, "SOS") != 0) {
      strncpy(pendingEvent, ev.type, cap - 1);
      pendingEvent[cap - 1] = '\0';
      pendingTs = ev.ts;
    }
  }
}

void networkSetup() {
  snprintf(g_topicData,   sizeof(g_topicData),   "smartbelt/%s/data",   DEVICE_CODE);
  snprintf(g_topicEvent,  sizeof(g_topicEvent),  "smartbelt/%s/event",  DEVICE_CODE);
  snprintf(g_topicStatus, sizeof(g_topicStatus), "smartbelt/%s/status", DEVICE_CODE);
  snprintf(g_topicCmd,    sizeof(g_topicCmd),    "smartbelt/%s/cmd",    DEVICE_CODE);

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // Tắt Modem-sleep để Windows Hotspot không giữ gói TCP 4-6 s làm lag realtime
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  WiFi.setTxPower(WIFI_TX_POWER);
  g_wifiClient.setNoDelay(true);

  Serial.printf("📶 Kết nối Laptop Hotspot \"%s\" (server %s)...\n", WIFI_SSID, MQTT_SERVER);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 5000) {
    delay(200);
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("✅ WiFi Hotspot OK, IP ESP32: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("⚠ Chưa vào được Hotspot, networkMqttTask sẽ tự thử lại trong nền");
  }

  // NTP (nếu Hotspot chia sẻ Internet; nếu không có Internet, httpTask tự đồng bộ từ Backend)
  configTime(0, 0, "pool.ntp.org", "time.google.com");

  g_mqtt.setServer(MQTT_SERVER, MQTT_PORT);
  g_mqtt.setBufferSize(4608);
  g_mqtt.setCallback(onMqttMessage);
  g_mqtt.setKeepAlive(15);
  g_mqtt.setSocketTimeout(3);
}

void networkMqttTask(void*) {
  uint32_t lastWifiAttempt = 0;
  uint32_t lastMqttAttempt = 0;
  uint32_t mqttRetryMs     = 3000;
  uint8_t  pubFailStreak   = 0;
  char     pendingEvent[8] = "";
  uint64_t pendingEventTs  = 0;

  for (;;) {
    uint32_t now = millis();

    if (WiFi.status() != WL_CONNECTED) {
      setMqttConnected(false);
      if (now - lastWifiAttempt > 8000) {
        lastWifiAttempt = now;
        Serial.printf("📶 Đang kết nối Hotspot \"%s\"...\n", WIFI_SSID);
        WiFi.disconnect(false);
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      }

      BeltEvent ev;
      while (popBeltEvent(ev)) {
        stashEvent(pendingEvent, sizeof(pendingEvent), pendingEventTs, ev);
      }
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }

    if (!g_mqtt.connected()) {
      setMqttConnected(false);
      if (now - lastMqttAttempt > mqttRetryMs) {
        lastMqttAttempt = now;
        char clientId[40];
        snprintf(clientId, sizeof(clientId), "ESP32-%s", DEVICE_CODE);
        Serial.printf("🔌 MQTT %s:%d ... ", MQTT_SERVER, MQTT_PORT);
        if (g_mqtt.connect(clientId, nullptr, nullptr, g_topicStatus, 1, true, "{\"online\":false}")) {
          Serial.println("OK");
          mqttRetryMs = 3000;
          setMqttConnected(true);
          g_mqtt.publish(g_topicStatus, "{\"online\":true}", true);
          g_mqtt.subscribe(g_topicCmd, 1);
        } else {
          mqttRetryMs = min<uint32_t>(mqttRetryMs * 2, 15000);
          Serial.printf("lỗi rc=%d, thử lại sau %lu s\n", g_mqtt.state(), (unsigned long)(mqttRetryMs / 1000));
        }
      }
    }

    bool connected = g_mqtt.connected();
    setMqttConnected(connected);

    if (connected) {
      g_mqtt.loop();

      // 1. Gửi lại event bị kẹt lúc mất mạng (nếu có)
      if (pendingEvent[0]) {
        char buf[80];
        uint64_t tsSend = hasSystemUnixTime() ? nowUnixMs() : pendingEventTs;
        snprintf(buf, sizeof(buf), "{\"ts\":%llu,\"type\":\"%s\"}", (unsigned long long)tsSend, pendingEvent);
        if (g_mqtt.publish(g_topicEvent, buf, false)) {
          Serial.printf("📤 Event (gửi lại): %s\n", buf);
          pendingEvent[0] = '\0';
        }
      }

      // 2. Ưu tiên xả toàn bộ event mới trong eventQueue trước batchQueue
      BeltEvent ev;
      while (popBeltEvent(ev)) {
        char buf[80];
        snprintf(buf, sizeof(buf), "{\"ts\":%llu,\"type\":\"%s\"}", (unsigned long long)ev.ts, ev.type);
        if (g_mqtt.publish(g_topicEvent, buf, false)) {
          Serial.printf("📤 Event: %s\n", buf);
          if (strcmp(ev.type, "SOS") == 0) pendingEvent[0] = '\0';
        } else {
          stashEvent(pendingEvent, sizeof(pendingEvent), pendingEventTs, ev);
        }
      }

      // 3. Gửi dữ liệu cảm biến 50 mẫu/lô
      SensorBatch batch;
      if (popSensorBatch(batch)) {
        if (publishBatchMqtt(batch)) {
          pubFailStreak = 0;
        } else {
          pubFailStreak++;
          recordMqttBatchDropped();
          Serial.println("❌ Publish MQTT thất bại");
          if (pubFailStreak >= 3) {
            pubFailStreak = 0;
            Serial.println("🔄 Reset kết nối MQTT do gửi thất bại liên tiếp");
            g_mqtt.disconnect();
          }
        }
      }
    } else {
      BeltEvent ev;
      while (popBeltEvent(ev)) {
        stashEvent(pendingEvent, sizeof(pendingEvent), pendingEventTs, ev);
      }
      discardAllSensorBatches();
    }

    vTaskDelay(pdMS_TO_TICKS(20));
  }
}
