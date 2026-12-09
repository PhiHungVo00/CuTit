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

## Lượt 2 (bổ sung)
- **Tiếng Việt** (`vi/`): 32 route chạy, không tràn, không crash; chữ Việt hiển thị đúng ("1 ngày" không lỗi số nhiều).
- **Giao diện tối** (`toi/`): chạy được nhưng chưa đồng bộ — thanh tab luôn trắng; `/kiem-tra/*`, `/on-tap`, thẻ bản đồ trang chủ vẫn nền sáng. Đây là chủ đích đã ghi ở `docs/BAN-GIAO-CODEX.md` ("app học chỉ dùng giao diện sáng ở giai đoạn này, thiết kế tối để cuối") nên KHÔNG sửa. Ảnh trong `anh/` ở lượt 1 là giao diện sáng (mặc định).
- **FPS/jank** (`dumpsys gfxinfo`, cột `jank` trong `ket-qua-route.json`): mỗi route chỉ ~2–5 khung (đứng yên sau khi dựng), p90 khung 34–150 ms, `/bat-dau` 150 ms là cao nhất. Emulator render phần mềm nên con số KHÔNG đại diện máy thật; chỉ dùng để so sánh tương đối. Cần đo cuộn/hoạt ảnh trên máy thật.
- **Nút Record (Phát âm)**: ảnh cho thấy nút nằm sát mép trên thanh tab khi chưa cuộn; chưa đo cuộn hết trang nên CHƯA kết luận lỗi, chưa sửa.
- **Chưa thử**: Landing (web tĩnh, chưa chụp); Admin (cần mật khẩu + TOTP của chủ app); camera, micro, gọi thoại (cần phần cứng thật).
- APK đã cài vẫn là bản trước khi sửa "1 days", nên ảnh tiếng Anh/tối còn lỗi đó; bản sửa được kiểm bằng test đơn vị, chưa build lại APK.

## Lượt 3 (kết luận các việc dở)
| Việc | Kết quả | Còn lại |
|---|---|---|
| Nút Record (Phát âm) | **Không phải lỗi.** Cuộn hết trang: đáy nút cách thanh tab ~100 px (đo bằng `do-record.mjs`; `lan3/record-*.png`). Chưa sửa vì không cần. | — |
| Build lại APK có bản sửa "1 days" | Trang chủ hiện **"1 day"** (ảnh `lan3/ngay_.png`); `/ho-so`, `/tien-do` có "1 day", không còn "1 days". | — |
| Landing | Chụp `landing/{vi,en,tai-apk}.png` (412 px): HTTP 200, không tràn ngang, 0 lỗi console. Ảnh minh họa nạp lười (lazy) nên phải cuộn mới hiện. | Chưa thử trên Chrome điện thoại thật |
| Camera, micro, gọi thoại, đo cuộn/hoạt ảnh | Không thử trên emulator. | Cần máy thật (chủ dự án đã cắm điện thoại; mình KHÔNG chạm vào máy này, mọi lệnh adb lượt 3 đều khóa `-s emulator-5554`) |
| Admin | Không thử: cần mật khẩu + TOTP. | Chủ dự án tự thử |
| Dọn tiến trình | Đã dừng emulator, Gateway, preview Landing, adb forward. | — |
