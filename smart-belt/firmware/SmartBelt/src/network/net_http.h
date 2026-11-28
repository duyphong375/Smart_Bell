#pragma once
#include <Arduino.h>

// [Core 0 - Priority 1] Gửi HTTP POST /api/telemetry mỗi 5 s + đồng bộ giờ từ Laptop server khi Hotspot offline
void httpTask(void* param);
