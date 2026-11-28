# Smart Belt Backend

Backend Node.js (Express MVC) cho hệ thống Đai Lưng Thông Minh. Database: **MongoDB Atlas** (Mongoose).

## Cài đặt

```bash
npm install
cp .env.example .env   # rồi thay <db_password> trong MONGODB_URI bằng mật khẩu thật
```

MongoDB Atlas chỉ cho kết nối từ IP đã khai báo: vào Atlas → **Network Access** → *Add IP Address* (IP máy chạy backend, hoặc `0.0.0.0/0` khi demo). Nếu chưa thêm, backend báo `Could not connect to any servers in your MongoDB Atlas cluster`.

## Chạy

### 1. Khởi động Mosquitto (Docker)
```bash
cd ../.. && docker compose up -d
```

### 2. Seed dữ liệu mẫu (lần đầu)
```bash
npm run seed
```
⚠ Seed **xoá toàn bộ** users, workers, devices, alerts rồi tạo lại: admin, 5 công nhân, 4 đai (có `BELT-XX0H65` là đai thật, gán cho Lê Hoàng Cường).

### 3. Chạy server
```bash
npm run dev
```

Server chạy tại: http://localhost:4000

## Tài khoản mặc định
- Username: `admin`
- Password: `admin123`

## API Endpoints

| Method | Path | Mô tả |
|--------|------|--------|
| POST | `/api/auth/login` | Đăng nhập |
| GET | `/api/dashboard` | Thống kê tổng quan |
| GET/POST/PUT/DELETE | `/api/workers` | CRUD công nhân |
| GET/POST/PUT/DELETE | `/api/devices` | CRUD đai lưng (mã dạng `BELT-XXX`, trùng `DEVICE_CODE` firmware) |
| GET | `/api/devices/discovered` | Đai đang gửi MQTT nhưng chưa đăng ký |
| PUT | `/api/devices/:id/assign` | Gán/bỏ gán đai |
| GET | `/api/alerts` | Danh sách cảnh báo |
| PUT | `/api/alerts/:id/resolve` | Đánh dấu đã xử lý |

## MQTT Topics

| Topic | Chiều | Mô tả |
|-------|-------|--------|
| `smartbelt/{code}/data` | đai → server | Dữ liệu cảm biến mỗi giây |
| `smartbelt/{code}/event` | đai → server | SOS / CANCEL |
| `smartbelt/{code}/status` | đai → server | online / offline |
| `smartbelt/{code}/cmd` | server → đai | BUZZER_ON / BUZZER_OFF / RESOLVED |

## Thêm đai mới (ví dụ đai thật BELT-XX0H65)

1. Nạp firmware với `DEVICE_CODE = "BELT-XX0H65"`, `MQTT_SERVER` = IP máy chạy Mosquitto.
2. Bật đai. Nếu mã chưa có trong database, web hiện thông báo *"Đai BELT-XX0H65 đang gửi dữ liệu nhưng chưa được đăng ký"* → bấm **Thêm**.
3. Vào trang Đai lưng → **Gán** cho công nhân. Từ giây tiếp theo đai hiện trên bản đồ và bảng thẻ.

Ghi chú: file `app.js`, `bin/`, `routes/`, `public/` ở thư mục này là khung Express generator cũ, **không được dùng** (entry thật là `src/server.js`).
