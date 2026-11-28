#include "safety_io.h"
#include "../config/config.h"
#include "../core/shared_state.h"

namespace {
  void updateLed() {
    OutputMode mode;
    uint32_t t = 0;
    getOutputState(mode, t);

    switch (mode) {
      case OUT_ALARM:
        digitalWrite(PIN_LED, (t / 150) % 2 == 0);
        break;
      case OUT_RESOLVED:
        digitalWrite(PIN_LED, HIGH);
        if (t > 1500) setOutputMode(OUT_IDLE);
        break;
      case OUT_IDLE:
      default:
        if (!isMqttConnected()) digitalWrite(PIN_LED, (millis() / 1000) % 2 == 0);
        else digitalWrite(PIN_LED, (millis() % 3000) < 40);
        break;
    }
  }
}

void safetyIoSetup() {
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
  setOutputMode(OUT_IDLE, true);
}

void safetyButtonTask(void*) {
  bool btnStable        = false;
  bool btnLastRead      = false;
  uint32_t btnChangedAt = 0;
  uint32_t btnPressedAt = 0;
  bool sosSentThisPress = false;

  for (;;) {
    bool reading = (digitalRead(PIN_BUTTON) == LOW);
    uint32_t now = millis();

    if (reading != btnLastRead) {
      btnLastRead  = reading;
      btnChangedAt = now;
    }

    if (now - btnChangedAt >= DEBOUNCE_MS && reading != btnStable) {
      btnStable = reading;
      if (btnStable) {
        btnPressedAt     = now;
        sosSentThisPress = false;
      } else if (!sosSentThisPress) {
        uint32_t held = now - btnPressedAt;
        if (held <= CANCEL_MAX_MS) {
          OutputMode mode;
          uint32_t elapsed = 0;
          getOutputState(mode, elapsed);
          if (mode == OUT_ALARM && !isMqttConnected()) {
            Serial.println("❌ CANCEL - mất MQTT, tắt còi tại chỗ");
            setOutputMode(OUT_IDLE);
          } else {
            Serial.println("❌ CANCEL - hủy báo nhầm (chờ server xác nhận tắt còi)");
          }
          pushBeltEvent("CANCEL");
        }
      }
    }

    // Giữ đủ 3 giây -> SOS ngay lập tức tại chỗ kể cả khi mất Wi-Fi/MQTT
    if (btnStable && !sosSentThisPress && (now - btnPressedAt >= SOS_HOLD_MS)) {
      sosSentThisPress = true;
      Serial.println("🆘 SOS!");
      setOutputMode(OUT_ALARM, true);
      pushBeltEvent("SOS");
    }

    updateLed();
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}
