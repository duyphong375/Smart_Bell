# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React (JavaScript) + TailwindCSS, react-router-dom, axios, socket.io-client, react-leaflet (OpenStreetMap), recharts (tuỳ chọn), react-hot-toast. Pinned by `docs/02_thiet_ke_he_thong_pipeline.md` §11.

## Users

Một loại tài khoản duy nhất: quản lý / giám sát an toàn công trường (admin). Ngồi ở máy tính trong ban chỉ huy công trường, để web mở suốt ca làm việc, liếc nhìn định kỳ và phải phản ứng ngay khi có công nhân té ngã hoặc bấm SOS.

## Product Purpose

Đai lưng thông minh (ESP32 + MPU6050 + GPS NEO-6M) đeo ở thắt lưng công nhân; backend gom cửa sổ 3 giây tín hiệu, gọi mô hình AI 1D-CNN (train trên SisFall) để phát hiện té ngã. Web cho người giám sát: quản lý công nhân và đai, gán đai cho người, xem vị trí trên bản đồ, nhận cảnh báo té ngã / SOS kèm vị trí và SĐT người thân, bấm "Đã xử lý". Thành công = người giám sát biết trong vài giây ai ngã, ở đâu, gọi ai.

## Positioning

Đề tài giữa kỳ của nhóm kỹ thuật mạch (VKU). Trọng tâm là đai lưng + AI; web phải gọn, rõ, đủ chức năng quản lý và cảnh báo. Khác biệt: có giai đoạn chờ 15 giây (FALL_DETECTED) cho công nhân tự hủy báo nhầm trước khi thành ALERT.

## Operating Context

- Luồng trạng thái đai: NORMAL (xanh) → FALL_DETECTED (vàng, còi kêu, chờ 15 s) → ALERT (đỏ) → RESOLVED; OFFLINE (xám) khi mất dữ liệu > 10 s.
- Cảnh báo: FALL (AI) và SOS (giữ nút 3 s); trạng thái PENDING / RESOLVED / CANCELLED.
- Vị trí mặc định: Đại học Bách khoa - Đại học Đà Nẵng (16.0738, 108.1499). Trong nhà GPS mất → dùng vị trí cuối.
- Thiết bị thật mặc định: mã `BELT-000001` (và `BELT-XX0H65`).

## Capabilities and Constraints

- Contract API/MQTT/Socket.IO cố định trong `docs/02_thiet_ke_he_thong_pipeline.md`; không tự đổi tên field, topic, đơn vị.
- Web chỉ gọi axios trong `services/`; trang dùng hook.
- Trình duyệt chặn tự phát âm thanh: cần một lần tương tác sau đăng nhập.
- Máy phát triển hiện tại không có database: không chạy/test cục bộ.

## Evidence on Hand

Dữ liệu mẫu từ `dashboard/backend/src/seed.js` (5 công nhân, 3 đai). Không có ảnh, logo hay nhận diện thương hiệu có sẵn.

## Product Principles

1. Cảnh báo luôn thắng: một cảnh báo PENDING phải chiếm được sự chú ý ở mọi trang.
2. Ai – ở đâu – gọi ai: mọi cảnh báo trả lời ba câu này không cần bấm thêm.
3. Trạng thái đọc được từ xa bằng màu và hình, không chỉ bằng chữ.
4. Tiếng Việt, câu ngắn, thuật ngữ công trường.

## Accessibility & Inclusion

Giao diện tiếng Việt. Trạng thái không chỉ dựa vào màu (kèm chữ/hình) vì màu xanh/đỏ/vàng là mã trạng thái chính.
