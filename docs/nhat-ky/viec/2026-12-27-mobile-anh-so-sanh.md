# Ảnh so sánh React Native và web

Ngày 27/12/2026 · Phiên Codex · Issue #412 / PR #413

Thêm ảnh 45–59 trong `apps/mobile/scripts/emulator-smoke.mjs`. Mỗi ảnh báo kết quả riêng. Thẻ ôn được tạo bằng thao tác lưu từ phương ngữ. Hộp thư dùng hai tài khoản thử trên Gateway PGlite ở cổng 4030, với một chat riêng và một nhóm có tin mẫu. Ảnh 28 đã lưu màn thao tác xóa tài khoản, còn ảnh 48 mở trang hướng dẫn công khai từ màn đó.

## Đối chiếu với workflow chụp web

Điền các route cách nhau bằng dấu phẩy vào input `routes` của `.github/workflows/chup-man-hinh.yml`. Chạy một lượt cho mỗi giá trị `language`.

| Ảnh app | `routes` trên web | `language` | Thao tác hoặc dữ liệu cần để khớp ảnh |
|---|---|---|---|
| `45-hoc-them.png` | `/` | `vi` | Bấm **Thêm** trên lộ trình. |
| `46-muc-tieu-nhac-hoc.png` | `/#ct-reminder` | `vi` | Cuộn đến mục tiêu và nhắc học. |
| `47-camera-tu-vung.png` | `/hoi-thoai` | `vi` | Bấm **Học từ trong ảnh** để mở Camera từ vựng. |
| `48-xoa-tai-khoan-huong-dan.png` | `/xoa-tai-khoan` | `vi` | Trang hướng dẫn công khai. |
| `49-bai-hoc-cau-dau.png` | `/bai-hoc/u0al1` | `vi` | Qua thẻ dạy chữ để tới câu chọn đáp án đầu tiên. |
| `50-on-tap-co-the.png` | `/on-tap` | `vi` | Lưu một từ ở `/phuong-ngu`, rồi bắt đầu ôn thẻ đến hạn. |
| `51-hop-thu.png` | `/tin-nhan` | `vi` | Đăng nhập tài khoản thử đủ điều kiện chat và có hai hội thoại. |
| `52-chat-ban-be.png` | `/tin-nhan/<id-chat-rieng>` | `vi` | Dùng ID cuộc trò chuyện riêng trên Gateway của lượt chụp web. |
| `53-chat-nhom.png` | `/tin-nhan/<id-chat-nhom>` | `vi` | Dùng ID nhóm trên Gateway của lượt chụp web. |
| `54-en-hoc.png` | `/` | `en` | |
| `55-en-luyen-tap.png` | `/luyen-tap-chung` | `en` | |
| `56-en-cu-tit.png` | `/hoi-thoai` | `en` | |
| `57-en-ban-be.png` | `/ban-be` | `en` | |
| `58-en-ho-so.png` | `/ho-so` | `en` | |
| `59-en-cai-dat.png` | `/cai-dat` | `en` | |
| `60-to-chu.png` | `/bai-hoc/u0bl6` | `vi` | Mở chương **Dấu thanh**, chọn chặng **Tập tô dấu thanh** (`smoke-gateway.mjs` đưa `u0bl6` lên đầu chương) và bấm **Xem lại nét viết**. |
| `61-thi-dua-ban-be.png` | `/ban-be` | `vi` | Bật `CHAT_ENABLED` và `FRIEND_CHALLENGES_ENABLED`; tài khoản bạn mời thi đua, tài khoản chính bấm nhận lời để mở vòng câu hỏi. |
| `62-cham-chi-xp.png` | `/ban-be` | `vi` | Bật `CHAT_ENABLED` và `DILIGENCE_ENABLED`; cả hai tài khoản chọn chia sẻ `verified-xp-v2` qua `/v1/diligence/xp/choice` rồi cuộn tới mục **XP đã xác minh**. |
| `63-su-kien-nhom.png` | `/ban-be` | `vi` | Bật `CHAT_ENABLED`, `PRIVATE_EVENTS_ENABLED`, `PRIVATE_EVENT_SHARING_ENABLED`; tạo sự kiện thử qua route localhost `/smoke/group-event/:groupId`, tick đồng ý và bấm tham gia. |
| `64-the-gia-su.png` | `/hoi-thoai` | `vi` | Gửi `do vui thanh dieu` tới Gia sư giả lập (`GEMINI_API_KEY` trống) để nhận thẻ **Luyện thanh điệu** và câu đố **Từ nào có dấu nặng?**. |
| `65-chinh-ta.png` | `/bai-hoc/u0dl14` | `vi` | Mở chương **Vần dễ**, chọn chặng **Chính tả** (`smoke-gateway.mjs` đưa `u0dl14` lên đầu chương) để hiện bài **Ghép thành tiếng**. |
| `66-noi-dung-phat-hanh.png` | `/` | `vi` | Gateway phát hành gói nội dung v1 (`u0a` đổi tiêu đề thành `Nguyên âm · Bản phát hành thử`) qua `/v1/content/manifest`; app đồng bộ về bản đồ học. |
| `67-en-ban-do-hoc.png` | `/` | `en` | Sau khi đổi ngôn ngữ sang tiếng Anh, quay về bản đồ học hiển thị `Vowels` và `a and o`. |

Input `routes` chỉ mở URL. Các trạng thái cần bấm hoặc có dữ liệu phải được chuẩn bị thêm trong lượt chụp web. Riêng 51–53 cần bật chat ở bản build web và Gateway, tạo dữ liệu thử và đăng nhập trên cùng Gateway. ID của lượt Android thuộc cơ sở dữ liệu tạm riêng.

## Kiểm tra

- `node --check` đạt cho `apps/mobile/scripts/emulator-smoke.mjs`, `apps/mobile/scripts/smoke-gateway.mjs`, `apps/mobile/scripts/call-smoke.mjs`.
- `npx tsc --noEmit -p .` và `npx jest --watchAll=false` trong `apps/mobile` đạt (18/18 bộ test, 168 passed, 1 skipped).
- Chạy `emulator-smoke.mjs` với APK debug hiện tại (`http://10.0.2.2:4030`) và `smoke-gateway.mjs` trên AVD `BeCuTit_Pixel_API35`:
  - Lượt đầu lỗi mạng do `wlan0` trên emulator không có route IPv4 tới `10.0.2.2`; sau khi `svc wifi disable` để chuyển về `eth0`, `http://10.0.2.2:4030/healthz/db` trả HTTP 200 và `33-tinh-trang.png` báo cả Trang web / Máy chủ / Dữ liệu hoạt động.
  - Lượt đầy đủ (`01`–`67`, mất 27 phút 24 giây): toàn bộ bước cũ (`Màn chính`, `Đăng nhập`, `Bài tập nạp động`, `Ghi âm`, `Màn con` 10–44, và 45–59) đều PASS; 5/8 ảnh mới (`61`, `62`, `63`, `66`, `67`) PASS ngay lượt đầu.
  - Sửa 3 selector/thao tác trong `emulator-smoke.mjs`: `openChapterLesson(chapter, lessonTitle)` bấm thẳng tên chặng (và bấm **Vẫn học** nếu có cảnh báo học sớm) thay vì `start-first-lesson` chỉ có ở chương hiện tại; `64-the-gia-su` gọi `hideKeyboard()` trước khi bấm **Gửi**.
  - Chạy lại riêng `60-to-chu`, `64-the-gia-su`, `65-chinh-ta` trên cùng AVD và Gateway: cả 3 đều PASS và đã mở kiểm ảnh.
- Đã nới timeout trong `.github/workflows/mobile-rn-apk.yml`: bước `Smoke React Native` từ `25` → `40` phút, job `android-smoke` từ `70` → `85` phút.
- Ghi chú quan sát thực tế (chưa sửa trong lượt này, cần theo dõi riêng):
  - `10-bai-hoc.png` chụp hơi sớm (sau `waitMs: 2000`, chưa đợi `lesson-close`) nên ra nền trống; `49-bai-hoc-cau-dau.png` đã hiển thị đủ bài học.
  - Trên Android 15 edge-to-edge, bàn phím mềm che thanh soạn tin ở `ChatScreen` (`loi-64-the-gia-su.png`) do chưa có `KeyboardAvoidingView`/inset IME; nút `Không nghe được lúc này` ở `65-chinh-ta.png` chạm nhẹ thanh điều hướng cử chỉ.
- Đã có thay đổi chưa commit sẵn ở `apps/mobile/src/friends/FriendsScreen.tsx` và `apps/mobile/src/friends/friendsApi.ts` (`loadFriendActivityFlags`) để app tự đọc công tắc tính năng bạn bè từ Gateway. Không chạy `git commit/push/merge`.
