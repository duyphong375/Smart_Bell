# Smart Belt Web

Web giám sát cho người quản lý an toàn: bảng thẻ kiểm diện theo tổ đội, bản đồ trực tiếp, quản lý công nhân / đai lưng, cảnh báo té ngã và SOS có chuông.

Stack: Vite + React (JavaScript), TailwindCSS, react-router-dom, axios, socket.io-client, react-leaflet (OpenStreetMap), react-hot-toast.

## Cài đặt & chạy

```bash
npm install
cp .env.example .env     # sửa VITE_API_URL nếu backend không ở localhost:4000
npm run dev              # http://localhost:5173
```

Build: `npm run build` → thư mục `dist/`.

| Biến | Ý nghĩa |
|---|---|
| `VITE_API_URL` | Địa chỉ backend |
| `VITE_MAP_CENTER` | Tâm bản đồ khi chưa có đai nào gửi GPS (`lat,lng`) |
| `VITE_SITE_NAME` | Tên công trường hiện ở đầu trang |

Đăng nhập: `admin / admin123` (sau khi chạy `npm run seed` ở backend).

## Cấu trúc

| Thư mục | Vai trò |
|---|---|
| `services/` | Nơi duy nhất gọi axios và Socket.IO |
| `hooks/` | Lấy dữ liệu cho trang, gộp dữ liệu realtime (`useDevices`, `useWorkers`, `useAlertList`) |
| `context/` | Đăng nhập, kết nối realtime, cảnh báo + chuông toàn cục |
| `pages/` | Tổng quan, Công nhân, Đai lưng, Cảnh báo, Đăng nhập |
| `components/` | Bảng thẻ, bản đồ, popup cảnh báo, form, modal |

## Ghi chú

- Chuông báo động được tổng hợp bằng Web Audio, không cần file mp3. Trình duyệt chặn âm thanh tới khi người dùng bấm vào trang một lần; góc phải đầu trang cho biết chuông đã bật hay chưa.
- Màu trạng thái (xanh an toàn, vàng nghi ngã, đỏ báo động, xám mất kết nối) chỉ dùng cho trạng thái đai. Đỏ không dùng cho nút hay trang trí.
