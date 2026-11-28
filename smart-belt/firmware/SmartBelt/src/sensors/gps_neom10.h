#pragma once
#include <Arduino.h>

// Khởi tạo UART2 cho GPS u-blox NEO-M10 (RX=GPIO16, TX=GPIO17, mặc định GPS_BAUD)
void gpsSetup();

// Xả dữ liệu tồn trong Serial2 trước khi vào vòng lặp task
void gpsFlushRx();

// [Core 1 - Priority 2] Đọc NMEA, tự dò baud & cập nhật GpsSnapshot
void gpsTask(void* param);
