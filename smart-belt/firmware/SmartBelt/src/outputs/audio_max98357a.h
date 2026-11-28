#pragma once
#include <Arduino.h>

// Khởi tạo giao tiếp I2S tới MAX98357A (BCLK=26, LRC=27, DIN=25)
bool audioSetup();

// [Core 0 - Priority 3] Phát còi hú (OUT_ALARM) và bíp xác nhận (OUT_RESOLVED) qua I2S DMA
void audioTask(void* param);
