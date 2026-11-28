#pragma once
#include <Arduino.h>

// Khởi tạo I2C MPU6050 và hiệu chuẩn 2 giây lúc khởi động (gọi trước khi chạy sensorTask)
bool mpuSetupAndCalibrate();

// Đọc điện áp pin (%) qua ADC1 nếu bật PIN_BATTERY_ADC >= 0, ngược lại trả -1
int readBatteryPercent();

// [Core 1 - Priority 4] Lấy mẫu MPU6050 đúng 50 Hz (20 ms), gom 50 mẫu/lô
void sensorTask(void* param);
