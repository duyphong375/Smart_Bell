/*
 * Chẩn đoán GPS u-blox NEO-M10 / NEO-6M trên ESP32 (chỉ cần ESP32 + GPS)
 *
 * Mỗi 2 giây in:
 *   - Số byte nhận, số câu NMEA đúng/sai checksum -> kiểm tra dây + baud
 *   - Vệ tinh NHÌN THẤY (GSV) + cường độ SNR từng vệ tinh (dB) -> kiểm tra anten
 *   - Trạng thái fix, vị trí, giờ UTC
 *
 * Lệnh gõ trong Serial Monitor (115200, New Line):
 *   r : bật/tắt in NMEA thô
 *   p : chế độ cầu nối cho phần mềm u-center
 *
 * Nối dây theo PCB: GPS TX -> GPIO16, RX -> GPIO17, VCC -> 5V (VIN), GND -> GND
 */
#include <TinyGPSPlus.h>

#define GPS_RX   16
#define GPS_TX   17
#define GPS_BAUD 38400  // Mặc định chuẩn NEO-M10 (đổi thành 9600 nếu mạch breakout flash sẵn 9600)

TinyGPSPlus gps;

TinyGPSCustom gsvTotal(gps, "GPGSV", 1);
TinyGPSCustom gsvIndex(gps, "GPGSV", 2);
TinyGPSCustom gsvInView(gps, "GPGSV", 3);
TinyGPSCustom satPrn[4], satElev[4], satSnr[4];

const int MAX_SATS = 40;
struct Sat { bool active; int elev; int snr; };
Sat sats[MAX_SATS];
Sat lastSats[MAX_SATS];

bool rawEcho = false;
uint32_t lastPrint = 0;

void setup() {
  Serial.begin(115200);
  Serial2.setRxBufferSize(4096);
  Serial2.begin(GPS_BAUD, SERIAL_8N1, GPS_RX, GPS_TX);

  for (int i = 0; i < 4; i++) {
    satPrn[i].begin(gps, "GPGSV", 4 + 4 * i);
    satElev[i].begin(gps, "GPGSV", 5 + 4 * i);
    satSnr[i].begin(gps, "GPGSV", 7 + 4 * i);
  }

  delay(300);
  Serial.println("\n==============================================");
  Serial.printf("  CHAN DOAN GPS u-blox NEO-M10 (%lu baud)\n", (unsigned long)GPS_BAUD);
  Serial.println("==============================================");
  Serial.println("Go 'r' = xem NMEA tho, 'p' = cau noi u-center\n");
}

void collectGsv() {
  if (!gsvTotal.isUpdated()) return;
  for (int i = 0; i < 4; i++) {
    int prn = atoi(satPrn[i].value());
    if (prn >= 1 && prn <= MAX_SATS) {
      sats[prn - 1].active = true;
      sats[prn - 1].elev = atoi(satElev[i].value());
      sats[prn - 1].snr = atoi(satSnr[i].value());
    }
  }
  if (atoi(gsvTotal.value()) == atoi(gsvIndex.value())) {
    memcpy(lastSats, sats, sizeof(sats));
    memset(sats, 0, sizeof(sats));
  }
}

void printReport() {
  uint32_t secs = millis() / 1000;
  Serial.printf("\n[%02lu:%02lu] byte=%lu  cau_dung=%lu  cau_loi=%lu\n",
    (unsigned long)(secs / 60), (unsigned long)(secs % 60),
    (unsigned long)gps.charsProcessed(), (unsigned long)gps.passedChecksum(), (unsigned long)gps.failedChecksum());

  if (gps.charsProcessed() < 10) {
    Serial.println("  => KHONG nhan duoc byte nao: kiem tra TX GPS -> GPIO16, GND chung, nguon VCC.");
    return;
  }
  if (gps.passedChecksum() == 0) {
    Serial.println("  => Nhan byte nhung toan rac: sai baud (thu 9600/38400/115200) hoac day long.");
    return;
  }

  int inView = gsvInView.isValid() ? atoi(gsvInView.value()) : 0;
  int tracking = 0, strongest = 0;
  Serial.printf("  Ve tinh GPGSV nhin thay: %d\n  PRN:SNR(dB) ", inView);
  for (int i = 0; i < MAX_SATS; i++) {
    if (!lastSats[i].active) continue;
    Serial.printf("%d:%d ", i + 1, lastSats[i].snr);
    if (lastSats[i].snr > 0) tracking++;
    if (lastSats[i].snr > strongest) strongest = lastSats[i].snr;
  }
  Serial.printf("\n  Dang thu song GPGSV: %d ve tinh, manh nhat %d dB\n", tracking, strongest);

  if (gps.location.isValid()) {
    Serial.printf("  >>> CO VI TRI: %.6f, %.6f  (dung %lu ve tinh, HDOP %.1f)\n",
      gps.location.lat(), gps.location.lng(),
      (unsigned long)gps.satellites.value(), gps.hdop.hdop());
  } else if (tracking == 0) {
    Serial.println("  => Mang ra ngoai troi thoang, mat gom anten huong len troi, cach ESP32 >= 20 cm.");
  } else if (tracking < 4 || strongest < 25) {
    Serial.println("  => Song yeu (can >= 4 ve tinh, SNR > 25 dB). Dat anten thoang hon.");
  } else {
    Serial.println("  => Song tot, dang tai du lieu quy dao. Cho them 1-2 phut.");
  }

  if (gps.time.isValid() && gps.date.isValid() && gps.date.year() > 2020) {
    Serial.printf("  Gio UTC tu GPS: %02d:%02d:%02d %02d/%02d/%04d\n",
      gps.time.hour(), gps.time.minute(), gps.time.second(),
      gps.date.day(), gps.date.month(), gps.date.year());
  }
}

void passthrough() {
  Serial.printf("\nCHE DO CAU NOI: dong Serial Monitor, mo u-center, chon COM nay o %lu baud. Reset ESP32 de thoat.\n", (unsigned long)GPS_BAUD);
  Serial.flush();
  Serial.updateBaudRate(GPS_BAUD);
  while (true) {
    while (Serial2.available()) Serial.write(Serial2.read());
    while (Serial.available()) Serial2.write(Serial.read());
  }
}

void loop() {
  while (Serial2.available()) {
    char c = (char)Serial2.read();
    if (rawEcho) Serial.write(c);
    gps.encode(c);
    collectGsv();
  }

  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == 'r' || c == 'R') {
      rawEcho = !rawEcho;
      Serial.printf("\n--- NMEA tho: %s ---\n", rawEcho ? "BAT" : "TAT");
    } else if (c == 'p' || c == 'P') {
      passthrough();
    }
  }

  if (!rawEcho && millis() - lastPrint >= 2000) {
    lastPrint = millis();
    printReport();
  }
}
