#pragma once
#include <Arduino.h>

// Khởi tạo Wi-Fi Laptop Hotspot (2.4 GHz), NTP và cấu hình MQTT PubSubClient
void networkSetup();

// [Core 0 - Priority 2] Duy trì Wi-Fi + MQTT, ưu tiên xả SOS/CANCEL trước dữ liệu 50 Hz
void networkMqttTask(void* param);
