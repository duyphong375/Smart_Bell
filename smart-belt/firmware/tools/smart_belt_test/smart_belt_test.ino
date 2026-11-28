/*
 * Smart Belt ESP32 - Firmware Test (Không cần cảm biến, test Wi-Fi Hotspot + MQTT + Web)
 *
 * Board: ESP32 Dev Module
 * Thư viện cần cài: PubSubClient, ArduinoJson
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// ===== CẤU HÌNH HOTSPOT LAPTOP =====
const char* WIFI_SSID     = "SmartBelt_Hotspot"; // Tên Wi-Fi Hotspot 2.4 GHz của laptop
const char* WIFI_PASSWORD = "12345678";          // Mật khẩu Hotspot
const char* MQTT_SERVER   = "192.168.137.1";     // IP gateway Windows Mobile Hotspot
const int   MQTT_PORT     = 1883;
const char* DEVICE_CODE   = "BELT-000001";       // Mã đai trong database
// ===================================

String topicData, topicEvent, topicStatus, topicCmd;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

const int BTN_SOS = 0;
unsigned long btnPressStart = 0;
bool btnWasPressed = false;

const int LED_PIN = 2;
bool buzzerOn = false;

unsigned long lastDataSend = 0;
const unsigned long DATA_INTERVAL = 1000;

unsigned long startTime = 0;
bool fallSimulated = false;

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, length)) return;

  const char* cmd = doc["cmd"];
  if (!cmd) return;

  Serial.print("📩 CMD nhận: ");
  Serial.println(cmd);

  if (strcmp(cmd, "BUZZER_ON") == 0) {
    buzzerOn = true;
    digitalWrite(LED_PIN, HIGH);
    Serial.println("🔔 BUZZER ON - LED nháy! (chờ 15s hoặc bấm CANCEL)");
  } else if (strcmp(cmd, "BUZZER_OFF") == 0) {
    buzzerOn = false;
    digitalWrite(LED_PIN, LOW);
    Serial.println("🔕 BUZZER OFF");
  } else if (strcmp(cmd, "RESOLVED") == 0) {
    buzzerOn = false;
    for (int i = 0; i < 4; i++) {
      digitalWrite(LED_PIN, !digitalRead(LED_PIN));
      delay(200);
    }
    digitalWrite(LED_PIN, LOW);
    Serial.println("✅ RESOLVED - Giám sát đã xử lý");
  }
}

void connectWiFi() {
  Serial.printf("📶 Đang kết nối Hotspot \"%s\"...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\n✅ WiFi OK! IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\n⚠ Chưa vào được Hotspot, sẽ thử lại trong loop");
  }
}

void connectMQTT() {
  static unsigned long lastWifiTry = 0;
  static unsigned long lastTry = 0;
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastWifiTry >= 8000) {
      lastWifiTry = millis();
      Serial.printf("📶 Kết nối lại Hotspot \"%s\"...\n", WIFI_SSID);
      WiFi.disconnect(false);
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
    return;
  }
  if (millis() - lastTry < 3000) return;
  lastTry = millis();

  Serial.printf("🔌 Kết nối MQTT %s:%d ... ", MQTT_SERVER, MQTT_PORT);
  String clientId = String("ESP32-") + DEVICE_CODE;
  if (mqttClient.connect(clientId.c_str(), nullptr, nullptr, topicStatus.c_str(), 1, true, "{\"online\":false}")) {
    Serial.println("OK");
    mqttClient.publish(topicStatus.c_str(), "{\"online\":true}", true);
    mqttClient.subscribe(topicCmd.c_str(), 1);
  } else {
    Serial.printf("lỗi rc=%d\n", mqttClient.state());
  }
}

void sendEvent(const char* type) {
  if (!mqttClient.connected()) return;
  JsonDocument doc;
  doc["ts"] = (unsigned long long)millis();
  doc["type"] = type;

  char buffer[128];
  serializeJson(doc, buffer);
  mqttClient.publish(topicEvent.c_str(), buffer, false);
  Serial.print("📤 Event: ");
  Serial.println(buffer);
}

void handleButton() {
  bool pressed = digitalRead(BTN_SOS) == LOW;
  if (pressed && !btnWasPressed) {
    btnPressStart = millis();
    btnWasPressed = true;
  } else if (!pressed && btnWasPressed) {
    unsigned long duration = millis() - btnPressStart;
    btnWasPressed = false;
    if (duration >= 3000) {
      sendEvent("SOS");
      Serial.println("🆘 SOS đã gửi!");
    } else if (duration >= 50) {
      sendEvent("CANCEL");
      Serial.println("❌ CANCEL đã gửi!");
    }
  }
}

void sendSensorData() {
  if (!mqttClient.connected()) return;
  JsonDocument doc;
  doc["ts"] = (unsigned long long)millis();
  doc["battery"] = 85 + random(-5, 5);

  JsonObject gps = doc["gps"].to<JsonObject>();
  gps["lat"] = 16.0738 + random(-100, 100) * 0.00001; // Quanh ĐHBK Đà Nẵng
  gps["lng"] = 108.1499 + random(-100, 100) * 0.00001;
  doc["gpsSats"] = 8;

  JsonArray samples = doc["samples"].to<JsonArray>();
  bool doFall = false;
  unsigned long elapsed = millis() - startTime;
  if (!fallSimulated && elapsed > 20000 && elapsed < 22000) {
    doFall = true;
    fallSimulated = true;
    Serial.println("💥 GIẢ LẬP TÉ NGÃ!");
  }

  for (int i = 0; i < 50; i++) {
    JsonArray sample = samples.add<JsonArray>();
    if (doFall) {
      sample.add(roundf(random(-400, 400) / 100.0 * 1000) / 1000);
      sample.add(roundf(random(-500, 100) / 100.0 * 1000) / 1000);
      sample.add(roundf(random(-300, 300) / 100.0 * 1000) / 1000);
      sample.add(roundf(random(-500, 500) / 10.0 * 1000) / 1000);
      sample.add(roundf(random(-500, 500) / 10.0 * 1000) / 1000);
      sample.add(roundf(random(-300, 300) / 10.0 * 1000) / 1000);
    } else {
      sample.add(roundf(random(-10, 10) / 100.0 * 1000) / 1000);
      sample.add(roundf(random(-10, 10) / 100.0 * 1000) / 1000);
      sample.add(roundf(random(95, 105) / 100.0 * 1000) / 1000); // +Z hướng lên trời giống đai thật
      sample.add(roundf(random(-20, 20) / 10.0 * 1000) / 1000);
      sample.add(roundf(random(-20, 20) / 10.0 * 1000) / 1000);
      sample.add(roundf(random(-20, 20) / 10.0 * 1000) / 1000);
    }
  }

  char buffer[4096];
  size_t len = serializeJson(doc, buffer, sizeof(buffer));
  if (mqttClient.publish(topicData.c_str(), buffer, false)) {
    Serial.printf("📤 Data sent (%d bytes) | fall: %s\n", (int)len, doFall ? "YES 💥" : "no");
  } else {
    Serial.println("❌ Publish failed!");
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(BTN_SOS, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  topicData   = String("smartbelt/") + DEVICE_CODE + "/data";
  topicEvent  = String("smartbelt/") + DEVICE_CODE + "/event";
  topicStatus = String("smartbelt/") + DEVICE_CODE + "/status";
  topicCmd    = String("smartbelt/") + DEVICE_CODE + "/cmd";

  connectWiFi();
  mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
  mqttClient.setBufferSize(4608);
  mqttClient.setCallback(onMqttMessage);
  connectMQTT();

  startTime = millis();
  Serial.println("✅ Test Mode sẵn sàng! Giữ BOOT 3s = SOS, nhấn nhanh = CANCEL.");
}

void loop() {
  if (!mqttClient.connected()) connectMQTT();
  mqttClient.loop();
  handleButton();

  if (millis() - lastDataSend >= DATA_INTERVAL) {
    lastDataSend = millis();
    sendSensorData();
  }

  if (buzzerOn) {
    digitalWrite(LED_PIN, (millis() / 300) % 2);
  }
}
