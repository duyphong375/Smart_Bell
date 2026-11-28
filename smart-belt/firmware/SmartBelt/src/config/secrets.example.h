#pragma once

// Sao chép file này thành "secrets.h" (cùng thư mục) để ghi đè thông tin Wi-Fi Hotspot / Server / Mã đai
// mà không bị đưa lên Git (secrets.h đã nằm trong .gitignore).

#define WIFI_SSID       "SmartBelt_Hotspot"  // Tên Windows Mobile Hotspot (băng tần 2.4 GHz)
#define WIFI_PASSWORD   "12345678"           // Mật khẩu Hotspot (tối thiểu 8 ký tự)
#define MQTT_SERVER     "192.168.137.1"      // IP gateway mặc định của Windows Mobile Hotspot
#define MQTT_PORT       1883
#define HTTP_PORT       4000
#define DEVICE_CODE     "BELT-000001"        // Phải trùng mã đai đã đăng ký trên web
#define DEVICE_API_KEY  ""                   // Trùng DEVICE_API_KEY trong dashboard/backend/.env (trống = không kiểm tra)
