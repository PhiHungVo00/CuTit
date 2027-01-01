# Theo dõi lỗi và hạn mức

Lỗi của máy chủ, web và APK gửi về Sentry (gói miễn phí). Sentry gửi email cho chủ dự án khi có **lỗi mới**, lỗi đã sửa bị lặp lại, hoặc **hạn mức** chạm 80% và 100%.

| Project Sentry | Nhận từ | Bật bằng |
|---|---|---|
| `becutit-gateway` | máy chủ, cảnh báo hạn mức | `SENTRY_DSN` trong tệp cấu hình Gateway |
| `becutit-app` | web và APK (nhãn `source` = `web` hoặc `android`) | `VITE_SENTRY_DSN` lúc dựng bản phát hành |

Không đặt hai biến này thì không có gì được gửi ra ngoài.

Khi thêm CSP cho web app, phải cho phép `connect-src https://*.ingest.us.sentry.io`, nếu không báo lỗi bị chặn âm thầm.

## Gửi gì, không gửi gì

Gửi: loại lỗi, câu báo lỗi đã lọc, tên tệp và số dòng trong mã, phiên bản app, kênh, số chính của Android và trình duyệt, mẫu đường dẫn (`/v1/x/:id`).

Không gửi: mã người dùng, IP, tin nhắn, giọng nói, ảnh, header, mã đăng nhập, địa chỉ trang, thao tác. Bộ lọc `packages/shared/src/monitoring` dựng lại sự kiện từ danh sách trường cho phép, nên SDK bản mới có thu thêm thì cũng không lọt. Chữ trong ngoặc kép, email, số điện thoại, IP, mã dài đều bị che.

Giới hạn: bộ lọc không nhận ra được tên người viết trần trong câu báo lỗi. Khi viết mã, **không ghép dữ liệu người dùng vào `new Error(...)`**; cần thì đặt trong ngoặc kép.

Báo lỗi trên web và APK chỉ bắt lỗi JavaScript. App Android sập ở phần Java thì chưa được báo.

App React Native (`apps/mobile`) cũng gửi về `becutit-app` bằng `fetch` thuần theo giao thức envelope (không dùng SDK native hay thư viện mới), bật qua biến môi trường `CUTIT_SENTRY_DSN` lúc dựng (workflow phát hành lấy từ `VITE_SENTRY_DSN` của `phat-hanh.yml`, nhúng bằng `DefinePlugin` trong `apps/mobile/rspack.config.mjs`). Không đặt `CUTIT_SENTRY_DSN` (dev, test, CI smoke) hoặc khi `__DEV__` bật thì không cài handler và không gửi gì. Báo cáo **không gửi câu báo lỗi (`message`)** kể cả đã lọc (`exception.values[].value` để chuỗi rỗng `""`) và **không gửi nhãn `cause`**: chỉ gửi loại lỗi (`type` đã kiểm dạng định danh và không trùng `message`), vị trí trong mã (`frames` chỉ giữ tên tệp cuối và tên hàm JS hợp lệ), `release` dạng `becutit-rn@<phiên bản>`, và nhãn `source=android|ios`, `app_version`, `os` (chỉ `"Android <số chính>"` hoặc `"iOS <số chính>"`), `where=window|promise|screen`. `message` chỉ được dùng cục bộ để lọc nhiễu, chống gửi trùng (thay URL bằng `[url]` khi tạo khóa gộp) và tách `frames` từ stack. Giống web/APK cũ, app RN chỉ bắt lỗi JavaScript (`ErrorUtils`, promise rejection trên Hermes, error boundary), chưa báo sập ở tầng Java/Kotlin hay Objective-C/Swift; mỗi lần mở app tối đa 5 lỗi khác nhau.

Việc nền hỏng được báo khi ghi `log.warn` hoặc `log.error` kèm `{ err }`. Nếu lỗi có thể chứa dữ liệu người dùng (như gửi thư), đừng ghi `err`; ghi `{ code: errCode(err), report: true }`, chỉ câu mô tả và mã lỗi được gửi.

## Trần số lần gửi

Máy chủ: mỗi lỗi một lần mỗi giờ, 100 lỗi mỗi ngày. Các mốc này nhớ qua lần khởi động lại (tệp `sentry-state.json` cạnh `BLOB_DIR`, chỉ có mã băm và giờ), nên máy chủ sập liên tục cũng không đốt hết hạn mức. Cảnh báo hạn mức không tính vào trần 100, gửi hỏng thì thử lại ở giờ sau. Web và APK: mỗi lần mở app tối đa 5 lỗi khác nhau. Gói miễn phí có 5.000 lỗi mỗi tháng.

## Hạn mức được theo dõi

Kiểm mỗi giờ, cùng lượt dọn dẹp vốn đã mở cơ sở dữ liệu nên không làm Neon thức thêm.

| Hạn mức | Nguồn số đo | Trần |
|---|---|---|
| Giờ chạy và lưu lượng Neon | API quản lý của Neon | 100 giờ, 5 GB mỗi tháng |
| Dung lượng cơ sở dữ liệu | Postgres | 1 GB |
| Lượt, token, giây nghe, ảnh AI | bảng `ai_global_usage` | `GLOBAL_MAX_*` |
| Groq theo từng model | header Groq trả về sau mỗi lần gọi | Groq tự báo |
| Thư mỗi ngày | bảng `ai_global_usage` | `MAIL_DAILY_CAP` |
| Ổ đĩa máy chủ | hệ điều hành | cỡ ổ |

Gemini không trả số lượt còn lại, nên chỉ biết qua trần `GLOBAL_MAX_*` do ta đặt.

## Bật trên máy chủ (một lần)

1. Lấy DSN: Sentry → `becutit-gateway` → Settings → Client Keys. Đặt `SENTRY_DSN`, và `SENTRY_RELEASE` là mã commit đang chạy.
2. Tạo khóa Neon **chỉ cho dự án này**: Neon Console → Organization settings → API keys → *Project-scoped*. Đặt `NEON_API_KEY` và `NEON_PROJECT_ID`. Không dán khóa vào chat.
3. Khởi động lại Gateway, rồi thử trong thư mục Gateway: `QUOTA_ALERT_PCT=0.01 node dist/scripts/monitoring-test.js`. Phải thấy một lỗi thử và các cảnh báo hạn mức trong Sentry.

## Đọc stack của web và APK

Tên tệp trên Sentry là bản đã nén (`assets/app-….js:1:2345`). Lấy phiên bản ở mục *Release*, chuyển về đúng commit của bản đó, đặt cùng `version` trong `apps/host-shell/package.json` và cùng các biến `VITE_*` của `phat-hanh.yml`, rồi dựng với `SOURCEMAP=1`. Tệp `.map` cạnh tệp cùng tên cho biết dòng gốc.
