# App React Native: tổng kết ngày 26–27/12/2026

Việc #412 / PR #413. Claude điều phối và rà; Codex và agy viết code. Chỉ thêm `apps/mobile`; web, Gateway và `packages/*` không đổi.

| Việc | Đã kiểm thế nào | Chưa kiểm |
| --- | --- | --- |
| Giao diện theo web (đợt 1–3 chủ dự án đã duyệt, đợt 4–5 chờ duyệt) | Ảnh máy ảo CI đặt cạnh ảnh web | Điện thoại thật |
| Đăng nhập, nạp bài tập, gọi thoại với web | Smoke máy ảo CI | Điện thoại thật |
| Ghi âm PCM 16 kHz | AVD trên PC: có tiếng (RMS 0,00118). CI: im lặng | Điện thoại thật |
| Phiên đăng nhập trong Keystore, đồng bộ, dọn mic/camera | Jest, biên dịch Kotlin, smoke CI | Trường hợp khóa hỏng trên thiết bị, bản release (R8) |
| Xóa tài khoản, tải dữ liệu, camera từ vựng, mục tiêu và nhắc học | Jest, biên dịch Kotlin | Thao tác trên thiết bị |

Còn thiếu so với web: đăng nhập Google (cần OAuth client), thông báo nền (FCM), liên kết HTTPS, ký bản release, iOS chưa dựng.
