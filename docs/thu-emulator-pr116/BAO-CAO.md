# Thử PR #116 trên giả lập Android (09/12/2026)

- Nguồn: head PR #116 (`f352cfd`), APK debug flavor `play`, AVD `BeCuTit_Pixel_API35` (Android 15), Gateway local :4031 (PGlite, không khóa Gemini). Ngôn ngữ máy: English.
- Cách chạy: `chay-route.mjs` điều khiển WebView qua DevTools, đi qua 32 đường dẫn (31 route + `/`), chụp `adb exec-out screencap` vào `anh/`, log từng route ở `logcat-*.txt`, kết quả đo ở `ket-qua-route.json`, log Gateway ở `gateway*.log`. `ghep-anh.mjs` ghép ảnh xem nhanh.
- Chưa làm: landing và admin (admin cần TOTP; landing là web tĩnh, không phải app); chưa thử tiếng Việt, giao diện sáng, camera/micro thật, gọi thoại; chưa đo FPS (chỉ nhìn tải trang ~2,5 giây/route, không thấy treo).

## Kết quả
| Hạng mục | Kết quả |
|---|---|
| Crash app (`FATAL`/ANR của `vn.edu.uit.becutit`) | 0 |
| Route trắng/không dựng | 0 (32/32 có tiêu đề) |
| Tràn ngang (scrollWidth > viewport) | 0 route; `/van-hoa` có 5 phần tử vượt mép phải — là dải chip cuộn ngang chủ ý (thấy chip "F…" cắt mép), không phải lỗi |
| Gateway 5xx | 0 |
| Gateway 4xx | `GET /v1/chat/conversations` 403 (chưa tạo tài khoản thật, màn hiện "Create account to chat" — đúng thiết kế); 404 `/media/packs/u1.json`, `/audio/packs/*.json` vì Gateway dev không dựng gói âm thanh/ảnh (môi trường, không phải lỗi mã; bài học vẫn hiện chữ) |
| Cảnh báo WebView "Mixed Content" | do thử trên Gateway http://10.0.2.2 (bản debug cho phép); sẽ không có khi dùng https |
| Ngoài app | `Fatal signal 11` thuộc tiến trình `com.google.android.tts` (ExoPlayer) của hệ thống, không phải app |

## Lỗi tìm thấy
1. **Số ít bị chia số nhiều: "1 days"** (en) ở thẻ chuỗi ngày trang chủ, Hồ sơ và Tiến độ. **Đã sửa** (thêm khóa `…One`, chọn theo n===1) — 6 tệp, test mfe-path 62/62, mfe-learner 118/118, tsc sạch.
2. Chưa sửa/ghi nhận: nút tab bar che phần dưới nội dung dài (Tone lab: nút Record nằm sát mép trên tab bar, cuộn được); nên đo thêm trên máy thật.

## Ảnh
`anh/*.png` (1080×2400, một ảnh mỗi route, tên = đường dẫn đổi `/` thành `_`; trang chủ = `home.png`).
