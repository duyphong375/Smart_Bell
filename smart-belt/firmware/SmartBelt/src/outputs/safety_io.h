#pragma once
#include <Arduino.h>

// Khởi tạo chân nút SOS/CANCEL (GPIO 0) và LED onboard (GPIO 2)
void safetyIoSetup();

// [Core 1 - Priority 3] Quét nút bấm (10 ms) + cập nhật LED trạng thái
void safetyButtonTask(void* param);
