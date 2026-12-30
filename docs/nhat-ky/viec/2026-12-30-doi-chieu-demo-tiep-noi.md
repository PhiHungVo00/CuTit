# Đối chiếu ảnh web|app và chạy luồng demo React Native (tiếp nối)

- **Phiên agent:** Antigravity (Gemini Helium High)
- **Nhánh:** `claude/project-thread-3b1b7e-c-nhin`
- **Merge:** Giải quyết xung đột `apps/mobile/src/practice/PracticeScreen.tsx` (giữ cả `useWindowDimensions` từ nhánh hiện tại và `useTourScroll` từ `origin/main`), commit merge `e65432d1`.

## Đối chiếu commit `411d0a25` và ảnh `doi-chieu/`

- Đã đọc diff đầy đủ của `411d0a25` (`fix(mobile): sua cho lech web o man demo`) và xem đủ 17 ảnh đối chiếu web|app tại `scratchpad/doi-chieu/`.
- Xác nhận các chỉnh sửa trong `411d0a25` đều hợp lý và khớp web:
  - `HomeScreen.tsx`, `TabBar.tsx`, `PracticeScreen.tsx`, `FriendsScreen.tsx`, `ReviewScreen.tsx`, `MoreParts.tsx`, `ToneGymSubScreen.tsx`, `SettingsSubScreen.tsx` (`settingsPaperEyebrow` có sẵn trong `src/i18n/learner.ts`), `ChatScreen.tsx`/`styles.ts`.
  - `ExerciseViews.tsx`: chuyển `<TeachTone />` nằm giữa `teachSyllable` và `teachMeaning` khớp `packages/exercises/src/teach/TeachCard.tsx`.
  - Ghi chú ảnh `doi-chieu/bai-05-doc-to.png`: nút `"Không nói được lúc này"` trên web chỉ có nền xanh nhạt do trạng thái `:hover` trong `cu-base.css`; trạng thái nghỉ trên mobile để nền trắng là đúng.
  - Ghi chú ảnh `doi-chieu/bai-08-the-day-tu-bo.png`: trên web `bò` lệch sang phải do khung `.person` khi có ảnh bài học; không ép căn giữa giả.
  - `ProfileScreen.tsx`: ngoài phạm vi chỉnh của `411d0a25` (giữ bản sau merge `origin/main`).
- Không cần sửa thêm mã nguồn `apps/mobile`.

## Kiểm tra build & kiểm thử tự động (`apps/mobile`)

- `npm ci`: PASS (1.121 gói).
- `npx tsc --noEmit -p .`: PASS.
- `npx jest --maxWorkers=2`: PASS (77/77 suite, 828 passed, 5 skipped, 833 total).
- `gradlew.bat :app:assembleDebug -PgatewayUrl=http://10.0.2.2:4030`: PASS (`BUILD SUCCESSFUL in 2m 32s`).

## Máy ảo `BeCuTit_Pixel_API35` (`emulator-5556`) & gateway PGlite RAM cô lập (`:4030`)

### 1. `apps/mobile/scripts/emulator-smoke.mjs`

- `PASS Màn chính`
- `PASS Bài tập nạp động` (`CuTitRemote: exercise/Exercise loaded`)
- `PASS Màn con` (37/38; `41-ma-moi` bị chặn do thiếu phiên tài khoản từ bước `Đăng nhập`)
- `PASS Ảnh so sánh bổ sung` (gồm `45-hoc-them`..`50-on-tap-co-the`, `60-to-chu`, `64-the-gia-su`, `65-chinh-ta`, `66-noi-dung-phat-hanh`, toàn bộ màn tiếng Anh `54-en-hoc`..`67-en-ban-do-hoc`, `68-huong-dan`, `69-thong-bao`, `70-thi-dua`, `71-chat-menu`)
- `FAIL Đăng nhập` — `SMOKE_LOGIN register-submit` và `register-status` đạt (`HTTP 200`), nhưng `logout-form` hết thời gian chờ `login-username` (gateway không nhận `POST /v1/auth/logout`); kéo theo `41-ma-moi`, `52-57`, `61-63` chưa chạy, và `51-hop-thu` mở màn `Chọn tên bạn bè` (hành vi khách chưa đặt tên).
- `FAIL Ghi âm` — lỗi môi trường máy ảo headless Windows không có nguồn âm thanh micro (`sampleRate=16000 channels=1 bits=16 durationMs=7328.0 bytes=234496 rms=0.000158`).

### 2. Luồng demo (`scratchpad/demo2/`)

Chạy với gateway PGlite RAM cô lập có hook log metadata an toàn trên `POST /v1/chat/turn` (không đọc `.env` thật hay `~/.becutit`, không log nội dung/token). Trước khi vào bài đầu `a và o`, tắt `Bài nói` trong **Cài đặt → Học** (`setting-speaking`: `true -> false`) để hoàn thành trọn bài tới màn tổng kết trên máy ảo không có micro.

- `PASS` Cài mới → màn chào (`01-man-chao.png`) → hướng dẫn chiếu sáng (`02-huong-dan.png`) → bong bóng (`02b-bong-bong.png`) → trang chủ (`03-trang-chu.png`)
- `PASS` Cài đặt (`17-cai-dat.png`) và tắt `Bài nói` (`before=true after=false`)
- `PASS` Làm **TRỌN** bài học `a và o` (`04-bai-hoc-day.png`, `04b-bai-hoc-day-bo.png`, `05-bai-hoc-cau-hoi.png`, `05b-bai-hoc-phan-hoi.png`, `06-bai-hoc-tong-ket.png` — **`+13 XP`**, `Đúng ngay lần đầu: 25%`, `1 ngày liên tiếp`)
- `PASS` Chat Cu Tít (`07-cu-tit-rong.png`, `08-cu-tit-chat.png`) — gateway log: `CHAT_TURN status=200 hasTargetDialect=true targetDialect=north hasLearnerLevel=true learnerLevel=1 mode=chat`
- `PASS` Thanh điệu (`09-luyen-tap.png`, `10-phat-am.png`, `11-phong-thanh.png`)
- `PASS` Tắt mạng (chế độ máy bay) → học/ôn offline (`12-trang-chu-offline.png`, `13-on-tap-offline.png`, hiện banner ngoại tuyến và `Lỗi gần đây (3)`) → bật lại mạng
- `PASS` Bạn bè + nút Thêm bạn (`14-ban-be.png`, `15-tim-ban.png` — cổng tạo tài khoản cho khách)
- `PASS` Hồ sơ (`16-ho-so.png` — cập nhật `1 ngày`, `3 phút`, `13 XP`)
- `PASS` Logcat không crash (`LOGCAT_BAD_COUNT=0`, chỉ có `I/ReactNativeJS: Running "BeCuTit"`)

## Chưa kiểm được

- Tín hiệu micro thật (`rms >= 0.001`) trên máy ảo headless Windows.
- Bước đăng xuất + đăng nhập lại (`logout-form`) trong `emulator-smoke.mjs` và các ảnh phụ thuộc phiên tài khoản (`41-ma-moi`, `51-57`, `61-63`).
- Giao diện tìm bạn sau khi đã tạo tài khoản và đặt `@tên` (luồng demo2 chạy tài khoản khách nên `Thêm bạn` mở cổng tạo tài khoản).
- Provider AI/STT/TTS/Vision thật ngoài internet (dùng fixture cô lập trên PGlite RAM).

## Dọn dẹp

- Đã dừng Gradle daemon (`gradlew.bat --stop`), tắt máy ảo `emulator-5556`, kiểm tra không còn gateway `:4030` hoặc tiến trình QEMU/emulator chạy nền.
