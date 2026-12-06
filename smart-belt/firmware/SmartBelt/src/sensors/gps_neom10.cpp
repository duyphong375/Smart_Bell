#include "gps_neom10.h"
#include "../config/config.h"
#include "../core/shared_state.h"
#include <TinyGPSPlus.h>
#include <string.h>
#include <stdlib.h>
#include <time.h>

namespace {
  TinyGPSPlus g_gps;

  struct GsvConstellation {
    int      cycleTracking;
    int      cycleBest;
    int      tracking;
    int      bestSnr;
    int      inView;
    uint32_t updatedAt;
  };

  constexpr int GPS_NUM_CONSTELLATIONS = 5; // GP, GA, GB/BD, GL, GQ
  GsvConstellation g_gsvConst[GPS_NUM_CONSTELLATIONS] = {};
  char     g_nmeaLine[128];
  uint8_t  g_nmeaLen       = 0;
  bool     g_nmeaInSent    = false;
  uint32_t g_gpsRawFixAt   = 0;
  uint32_t g_currentBaud   = GPS_BAUD;
  bool     g_baudLocked    = false;

  int nmeaHexVal(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
  }

  int gsvSlotFromTalker(char t0, char t1) {
    if (t0 == 'G' && t1 == 'P') return 0;                               // GPS
    if (t0 == 'G' && t1 == 'A') return 1;                               // Galileo
    if ((t0 == 'G' && t1 == 'B') || (t0 == 'B' && t1 == 'D')) return 2; // BeiDou
    if (t0 == 'G' && t1 == 'L') return 3;                               // GLONASS
    if (t0 == 'G' && t1 == 'Q') return 4;                               // QZSS
    return -1;
  }

  void gpsParseNmeaLine(char* line) {
    char* star = strchr(line, '*');
    if (!star || star[1] == '\0' || star[2] == '\0') return;
    int hi = nmeaHexVal(star[1]), lo = nmeaHexVal(star[2]);
    if (hi < 0 || lo < 0) return;

    uint8_t expect = (uint8_t)((hi << 4) | lo);
    uint8_t calc = 0;
    for (const char* p = line; p < star; p++) calc ^= (uint8_t)(*p);
    if (calc != expect) return;
    *star = '\0';

    char* fields[24];
    int nFields = 0;
    char* p = line;
    while (nFields < 24) {
      fields[nFields++] = p;
      char* comma = strchr(p, ',');
      if (!comma) break;
      *comma = '\0';
      p = comma + 1;
    }
    if (nFields < 4 || strlen(fields[0]) < 5) return;

    const char* id = fields[0];
    if (strcmp(id + 2, "RMC") == 0) {
      if (nFields > 2 && fields[2][0] == 'A') g_gpsRawFixAt = millis();
      return;
    }
    if (strcmp(id + 2, "GGA") == 0) {
      if (nFields > 6 && atoi(fields[6]) > 0) g_gpsRawFixAt = millis();
      return;
    }
    if (strcmp(id + 2, "GSV") != 0) return;

    int slot = gsvSlotFromTalker(id[0], id[1]);
    if (slot < 0) return;

    int totalMsg = atoi(fields[1]);
    int msgNum   = atoi(fields[2]);
    int inView   = atoi(fields[3]);
    if (totalMsg <= 0 || msgNum <= 0 || msgNum > totalMsg) return;

    GsvConstellation& c = g_gsvConst[slot];
    if (msgNum == 1) {
      c.cycleTracking = 0;
      c.cycleBest = 0;
    }

    int satCount = (nFields - 4) / 4;
    if (satCount > 4) satCount = 4;
    for (int i = 0; i < satCount; i++) {
      const char* snrStr = fields[7 + 4 * i];
      if (snrStr[0] != '\0') {
        int snr = atoi(snrStr);
        if (snr > 0) c.cycleTracking++;
        if (snr > c.cycleBest) c.cycleBest = snr;
      }
    }

    if (msgNum == totalMsg) {
      c.tracking  = c.cycleTracking;
      c.bestSnr   = c.cycleBest;
      c.inView    = inView;
      c.updatedAt = millis();
    }
  }

  void gpsFeedNmea(char ch) {
    if (ch == '$') {
      g_nmeaInSent = true;
      g_nmeaLen = 0;
      return;
    }
    if (!g_nmeaInSent) return;
    if (ch == '\r' || ch == '\n') {
      g_nmeaInSent = false;
      if (g_nmeaLen >= 8) {
        g_nmeaLine[g_nmeaLen] = '\0';
        gpsParseNmeaLine(g_nmeaLine);
      }
      g_nmeaLen = 0;
      return;
    }
    if (g_nmeaLen < sizeof(g_nmeaLine) - 1) {
      g_nmeaLine[g_nmeaLen++] = ch;
    } else {
      g_nmeaInSent = false;
      g_nmeaLen = 0;
    }
  }

  void gpsAutoBaud() {
    static const uint32_t BAUDS[] = {38400, 9600, 115200, 57600, 19200, 4800};
    static const size_t NUM_BAUDS = sizeof(BAUDS) / sizeof(BAUDS[0]);
    static uint8_t idx = 0;
    static bool initialized = false;
    static uint32_t lastCheck = 0, charsAtCheck = 0, passedAtCheck = 0;

    if (!initialized) {
      initialized = true;
      for (size_t i = 0; i < NUM_BAUDS; i++) {
        if (BAUDS[i] == GPS_BAUD) { idx = i; break; }
      }
      lastCheck     = millis();
      charsAtCheck  = g_gps.charsProcessed();
      passedAtCheck = g_gps.passedChecksum();
    }

    if (g_baudLocked) return;

    if (g_gps.passedChecksum() > 0) {
      g_baudLocked = true;
      Serial.printf("✅ GPS: nhận NMEA hợp lệ ở %lu baud\n", (unsigned long)g_currentBaud);
      return;
    }

    if (millis() - lastCheck < 2500) return;
    uint32_t chars  = g_gps.charsProcessed() - charsAtCheck;
    uint32_t passed = g_gps.passedChecksum() - passedAtCheck;
    lastCheck     = millis();
    charsAtCheck  = g_gps.charsProcessed();
    passedAtCheck = g_gps.passedChecksum();

    if (chars > 60 && passed == 0) {
      idx = (idx + 1) % NUM_BAUDS;
      g_currentBaud = BAUDS[idx];
      Serial.printf("   🔍 GPS: %lu byte chưa hợp lệ, thử baud %lu\n",
                    (unsigned long)chars, (unsigned long)g_currentBaud);
      Serial2.updateBaudRate(g_currentBaud);
      gpsFlushRx();
      g_nmeaInSent = false;
      g_nmeaLen = 0;
    }
  }

  void writeUbxPacket(uint8_t msgClass, uint8_t msgId, const uint8_t* payload, uint16_t len) {
    uint8_t hdr[6] = {
      0xB5, 0x62, msgClass, msgId,
      (uint8_t)(len & 0xFF), (uint8_t)((len >> 8) & 0xFF)
    };
    uint8_t ckA = 0, ckB = 0;
    for (int i = 2; i < 6; i++) {
      ckA += hdr[i];
      ckB += ckA;
    }
    for (uint16_t i = 0; i < len; i++) {
      ckA += payload[i];
      ckB += ckA;
    }
    Serial2.write(hdr, sizeof(hdr));
    Serial2.write(payload, len);
    uint8_t ck[2] = { ckA, ckB };
    Serial2.write(ck, sizeof(ck));
  }

  // Cấu hình chế độ Pedestrian + TIMEPULSE 1 Hz tương thích cả NEO-6M/8M (CFG-NAV5) và NEO-M10 (CFG-VALSET)
  void gpsConfigureReceiver() {
    static bool configured = false;
    if (configured || !g_baudLocked) return;
    configured = true;

    // 1) UBX-CFG-NAV5 (0x06 0x24, 36 byte) cho NEO-6M / NEO-8M: đặt dynModel = 3 (Pedestrian)
    //    (NEO-6M/8M mặc định đã bật sẵn LED TIMEPULSE 1 Hz khi có fix; NEO-M10 tự bỏ qua gói này)
    uint8_t nav5Cfg[36] = {};
    nav5Cfg[0] = 0x01; // mask LSB: bit 0 = apply dynModel
    nav5Cfg[1] = 0x00;
    nav5Cfg[2] = 0x03; // dynModel = 3 (PEDESTRIAN)
    nav5Cfg[3] = 0x03; // fixMode = 3 (Auto 2D/3D)
    writeUbxPacket(0x06, 0x24, nav5Cfg, sizeof(nav5Cfg));

    // 2) UBX-CFG-VALSET (0x06 0x8A) cho NEO-M10: bật TIMEPULSE 1 Hz (sáng 100 ms khi fix) + Pedestrian
    //    (NEO-6M/8M tự bỏ qua gói này)
    const uint8_t tp1Config[] = {
      0x00, 0x01, 0x00, 0x00,                         // version=0, layer=RAM (0x01)
      0x07, 0x00, 0x05, 0x10, 0x01,                   // CFG-TP-TP1_ENA = 1
      0x08, 0x00, 0x05, 0x10, 0x01,                   // CFG-TP-SYNC_GNSS_TP1 = 1
      0x0A, 0x00, 0x05, 0x10, 0x01,                   // CFG-TP-ALIGN_TO_TOW_TP1 = 1
      0x0C, 0x00, 0x05, 0x20, 0x01,                   // CFG-TP-TIMEGRID_TP1 = 1 (GPS: nháy ngay khi fix, không chờ bản tin UTC 12.5 phút)
      0x23, 0x00, 0x05, 0x20, 0x00,                   // CFG-TP-PULSE_DEF = 0 (PERIOD)
      0x30, 0x00, 0x05, 0x20, 0x01,                   // CFG-TP-PULSE_LENGTH_DEF = 1 (LENGTH, us)
      0x09, 0x00, 0x05, 0x10, 0x01,                   // CFG-TP-USE_LOCKED_TP1 = 1
      0x0B, 0x00, 0x05, 0x10, 0x01,                   // CFG-TP-POL_TP1 = 1 (rising edge)
      0x02, 0x00, 0x05, 0x40, 0x40, 0x42, 0x0F, 0x00, // CFG-TP-PERIOD_TP1 = 1000000 us
      0x04, 0x00, 0x05, 0x40, 0x00, 0x00, 0x00, 0x00, // CFG-TP-LEN_TP1 = 0 us (tắt khi chưa fix)
      0x03, 0x00, 0x05, 0x40, 0x40, 0x42, 0x0F, 0x00, // CFG-TP-PERIOD_LOCK_TP1 = 1000000 us (1 Hz)
      0x05, 0x00, 0x05, 0x40, 0xA0, 0x86, 0x01, 0x00, // CFG-TP-LEN_LOCK_TP1 = 100000 us (100 ms khi fix)
      0x21, 0x00, 0x11, 0x20, 0x03                    // CFG-NAVSPG-DYNMODEL = 3 (PEDESTRIAN)
    };
    writeUbxPacket(0x06, 0x8A, tp1Config, sizeof(tp1Config));
    Serial.println("💡 GPS: đã cấu hình Pedestrian + TIMEPULSE 1 Hz (tương thích NEO-6M/8M/M10)");
  }

  // Gửi giờ UTC (từ NTP/Backend) + tọa độ vùng sơ bộ xuống NEO-8M/M10 qua TX2 để rút ngắn Cold Start
  void gpsMaybeSendAiding() {
    static bool sentOnce = false;
    static uint32_t lastSentMs = 0;

    if (!g_baudLocked || !hasSystemUnixTime()) return;
    if (g_gps.location.isValid() && g_gps.location.age() < 5000) return;

    uint32_t now = millis();
    if (sentOnce && (now - lastSentMs < 30000)) return;

    time_t sec = (time_t)(nowUnixMs() / 1000ULL);
    struct tm utc = {};
    if (!gmtime_r(&sec, &utc) || utc.tm_year + 1900 < 2024) return;

    uint16_t year = (uint16_t)(utc.tm_year + 1900);
    uint8_t timePayload[24] = {
      0x10, 0x00, 0x00, 0x80,                         // UBX-MGA-INI-TIME_UTC, leapSecs unknown
      (uint8_t)(year & 0xFF), (uint8_t)(year >> 8),   // year
      (uint8_t)(utc.tm_mon + 1),                      // month (1..12)
      (uint8_t)utc.tm_mday,                           // day (1..31)
      (uint8_t)utc.tm_hour,                           // hour (0..23)
      (uint8_t)utc.tm_min,                            // minute (0..59)
      (uint8_t)utc.tm_sec,                            // second (0..59)
      0x00,                                           // reserved1
      0x00, 0x00, 0x00, 0x00,                         // ns
      0x05, 0x00,                                     // tAccS = 5 s
      0x00, 0x00,                                     // reserved2
      0x00, 0x00, 0x00, 0x00                          // tAccNs
    };
    writeUbxPacket(0x13, 0x40, timePayload, sizeof(timePayload));

    // Tọa độ tham khảo khu vực Đà Nẵng (bán kính 100 km) để thu hẹp tìm vệ tinh, không khóa cứng vị trí
    if (!sentOnce) {
      int32_t latE7 = 160738000L;   // 16.0738° N
      int32_t lngE7 = 1081499000L;  // 108.1499° E
      int32_t altCm = 1500L;        // 15 m
      uint32_t accCm = 10000000UL;  // 100 km
      uint8_t posPayload[20] = {
        0x01, 0x00, 0x00, 0x00,
        (uint8_t)(latE7 & 0xFF), (uint8_t)((latE7 >> 8) & 0xFF), (uint8_t)((latE7 >> 16) & 0xFF), (uint8_t)((latE7 >> 24) & 0xFF),
        (uint8_t)(lngE7 & 0xFF), (uint8_t)((lngE7 >> 8) & 0xFF), (uint8_t)((lngE7 >> 16) & 0xFF), (uint8_t)((lngE7 >> 24) & 0xFF),
        (uint8_t)(altCm & 0xFF), (uint8_t)((altCm >> 8) & 0xFF), (uint8_t)((altCm >> 16) & 0xFF), (uint8_t)((altCm >> 24) & 0xFF),
        (uint8_t)(accCm & 0xFF), (uint8_t)((accCm >> 8) & 0xFF), (uint8_t)((accCm >> 16) & 0xFF), (uint8_t)((accCm >> 24) & 0xFF),
      };
      writeUbxPacket(0x13, 0x40, posPayload, sizeof(posPayload));
      Serial.println("🛰 GPS: đã nạp giờ UTC & vị trí vùng (UBX-MGA-INI) hỗ trợ bắt vệ tinh nhanh");
    }

    sentOnce = true;
    lastSentMs = now;
  }

  void refreshSnapshot() {
    uint32_t now = millis();
    int tracking = 0, inView = 0, bestSnr = 0;
    for (int i = 0; i < GPS_NUM_CONSTELLATIONS; i++) {
      if (g_gsvConst[i].updatedAt != 0 && now - g_gsvConst[i].updatedAt < 5000) {
        tracking += g_gsvConst[i].tracking;
        inView   += g_gsvConst[i].inView;
        if (g_gsvConst[i].bestSnr > bestSnr) bestSnr = g_gsvConst[i].bestSnr;
      }
    }

    bool fix = g_gps.location.isValid() && g_gps.location.age() < 5000 &&
               !(g_gps.location.lat() == 0.0 && g_gps.location.lng() == 0.0);
    int satsUsed       = g_gps.satellites.isValid() ? (int)g_gps.satellites.value() : 0;
    int satsForPayload = (fix && satsUsed > 0) ? satsUsed : tracking;

    GpsSnapshot snap = {};
    snap.hasFix         = fix;
    snap.lat            = fix ? g_gps.location.lat() : 0.0;
    snap.lng            = fix ? g_gps.location.lng() : 0.0;
    snap.satsForPayload = satsForPayload;
    snap.satsUsed       = satsUsed;
    snap.tracking       = tracking;
    snap.inView         = inView;
    snap.bestSnr        = bestSnr;
    snap.hdop           = g_gps.hdop.isValid() ? g_gps.hdop.hdop() : 0.0;

    if (g_gps.date.isValid() && g_gps.time.isValid() && g_gps.time.age() < 2000) {
      snap.dateTimeValid     = true;
      snap.year              = g_gps.date.year();
      snap.month             = g_gps.date.month();
      snap.day               = g_gps.date.day();
      snap.hour              = g_gps.time.hour();
      snap.minute            = g_gps.time.minute();
      snap.second            = g_gps.time.second();
      snap.centisecond       = g_gps.time.centisecond();
      snap.dateTimeUpdatedMs = now - g_gps.time.age();
    }

    snap.charsProcessed = g_gps.charsProcessed();
    snap.passedChecksum = g_gps.passedChecksum();
    snap.failedChecksum = g_gps.failedChecksum();
    snap.currentBaud    = g_currentBaud;
    snap.rawFixRecent   = (g_gpsRawFixAt != 0 && now - g_gpsRawFixAt < 5000);

    updateGpsSnapshot(snap);
  }
}

void gpsSetup() {
  Serial2.setRxBufferSize(4096);
  Serial2.begin(GPS_BAUD, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  Serial.printf("🛰 GPS UART2 (RX=%d, TX=%d) @ %lu baud (NEO-6M/8M/M10)\n",
                PIN_GPS_RX, PIN_GPS_TX, (unsigned long)GPS_BAUD);
}

void gpsFlushRx() {
  while (Serial2.available()) Serial2.read();
}

void gpsTask(void*) {
  uint32_t lastRefresh = 0;
  for (;;) {
    bool gotBytes = false;
    while (Serial2.available()) {
      char c = (char)Serial2.read();
      if (isGpsEcho()) Serial.write(c);
      g_gps.encode(c);
      gpsFeedNmea(c);
      gotBytes = true;
    }
    gpsAutoBaud();
    gpsConfigureReceiver();
    gpsMaybeSendAiding();

    uint32_t now = millis();
    if (gotBytes || (now - lastRefresh >= 200)) {
      refreshSnapshot();
      lastRefresh = now;
    }
    vTaskDelay(pdMS_TO_TICKS(5));
  }
}
