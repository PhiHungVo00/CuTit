# Tua tin thoại trong chat bạn bè (React Native)

- **Ngày:** 2027-01-01
- **Phiên agent:** Phiên agy (Gemini Helium High) — chỉ sửa tệp (không có quyền chạy lệnh)

## Đã đọc tham chiếu web

- Đọc `apps/mfe-social/src/media/VoiceBubble.tsx` và `apps/mfe-social/src/media/AttachmentView.tsx` (không sửa web).
- Web hiện hỗ trợ: phát / tạm dừng, phát tiếp đúng vị trí (`<audio>`), vị trí thật qua `onTimeUpdate`, hết bài về `0:00`, hiển thị `M:SS` (`tabular-nums`, đang phát hoặc `pos > 0` thì hiện `pos`, ngược lại hiện `durationMs`), và hoãn đổi URL ký khi đang phát để đổi lúc tạm dừng rồi khôi phục `currentTime`.
- **Ghi nhận khác biệt:** Trên web, hình sóng hiện chỉ trang trí (`data-waveform aria-hidden="true"`, chưa có tua bằng chuột/chạm). Theo yêu cầu việc này, app RN làm đầy đủ hành vi của web **và** thêm tua trực tiếp trên hình sóng (chạm/kéo) cùng trợ năng TalkBack/VoiceOver (`adjustable`, `increment`/`decrement`).

## Việc đã làm

1. **Module native `CuTitPlayback` (giữ nguyên toàn bộ API cũ `play`, `speak`, `speakWithLang`, `stop`):**
   - Android (`PlaybackModule.kt`): thêm `pause()`, `resume()`, `seek(positionMs)`, `getPosition()`. Theo dõi `prepared`, `paused`, `pauseRequested`, `pendingSeekMs`, `seekTargetMs`, `playbackRate`, `rateApplied`; chặn `playbackParams` tự chạy nếu đang chờ tạm dừng trước `onPrepared`; dùng `seekTo(Int)` (hỗ trợ API 24+) và `setOnSeekCompleteListener` kèm ngưỡng `350ms` để tránh nhảy lùi thanh tiến độ.
   - iOS (`CuTitPlayback.m`): thêm `pause:`, `resume:`, `seek:resolve:reject:`, `getPosition:`. Bổ sung `#import <CoreMedia/CoreMedia.h>`, kẹp `rate` về `[0.25, 4.0]`, sửa kiểm tra timeout 8s để không hủy player hợp lệ khi đang tạm dừng hoặc đã `ReadyToPlay`, dùng `_seekSeq` tránh callback tua cũ ghi đè tua mới. Không đụng `CuTitSecureStorage`.
2. **Tầng JS `apps/mobile/src/audio/playSample.ts`:**
   - Thêm kiểu `PlaybackState`, `PlaybackPosition` và các hàm `supportsRemotePlaybackControls()`, `isPlaybackInterrupted()`, `pauseRemoteAudio()`, `resumeRemoteAudio()`, `seekRemoteAudio()`, `getRemoteAudioPosition()`.
   - Thêm tùy chọn `{ startAtMs?: number }` (không phá chữ ký gọi cũ `playRemoteAudio(url)`) để tua ngay sau khi `native.play` được gọi.
   - Dùng `activeRemoteId` và `focusEpoch` để không rò rỉ hoặc nhả nhầm audio focus khi tạm dừng/phát tiếp nhanh, khi bị nguồn khác ngắt, hoặc khi phát hết bài.
3. **Từ điển `apps/mobile/src/i18n/social.ts`:**
   - Thêm khóa `media.seek` (vi: `"Vị trí tin thoại"`, en: `"Voice message position"`).
4. **Bong bóng tin thoại `apps/mobile/src/friends/ChatAttachment.tsx`:**
   - Thay đồng hồ JS bằng vị trí và thời lượng thật từ `getRemoteAudioPosition()` (poll 150ms chỉ khi đang phát, dừng khi tạm dừng/kết thúc/unmount).
   - Tạm dừng gọi `pauseRemoteAudio()` giữ player native + nhả audio focus; phát tiếp gọi `resumeRemoteAudio()` đúng chỗ (fallback `playRemoteAudio` kèm `startAtMs` nếu player bị giải phóng).
   - Bị ngắt bởi nguồn âm khác (`interrupted`) thì dừng gọn, giữ `pos`, không hiện lỗi `media.loadFail`.
   - Đổi URL ký khi đang phát vẫn hoãn tới lúc tạm dừng; khi tạm dừng (hoặc khi URL đổi lúc đang tạm dừng) giải phóng player cũ nhưng giữ `pos` để lần phát tiếp nạp URL mới và tua lại đúng vị trí.
   - Tua bằng chạm/kéo trên hình sóng (`waveformTouch` cao 44px, `pointerEvents="none"` cho hàng cột để `locationX` luôn đúng khung), không để polling ghi đè khi đang kéo; hỗ trợ tua trước lần phát đầu; hỗ trợ `onResponderTerminate` an toàn.
   - Trợ năng TalkBack/VoiceOver: `accessibilityRole="adjustable"`, `accessibilityLabel={t('media.seek')}`, `accessibilityValue` (`min`, `max`, `now`, `text`), `accessibilityActions` (`increment`/`decrement`), bước 5 giây (clip >= 10s) hoặc 1 giây (clip < 10s).
   - Fallback an toàn khi chạy trên bản native cũ thiếu 4 hàm mới.
5. **Kiểm thử Jest:**
   - Tạo `apps/mobile/__tests__/chatAttachment.test.tsx` (11 test: phát/poll/tạm dừng/phát tiếp/hết bài, `interrupted` không báo lỗi, lỗi thật báo `media.loadFail`, kéo tua không bị poll đè, tua trước khi phát lần đầu, TalkBack tăng/giảm có kẹp biên, bước 1s cho clip ngắn, hoãn đổi URL ký và tua lại đúng chỗ, fallback native cũ, unmount khi đang tạm dừng, chống race focus khi pause chậm + resume nhanh).

## Tệp đã sửa / tạo

- `apps/mobile/android/app/src/main/java/vn/edu/uit/becutit/rn/audio/PlaybackModule.kt`
- `apps/mobile/ios/BeCuTit/CuTitPlayback.m`
- `apps/mobile/src/audio/playSample.ts`
- `apps/mobile/src/i18n/social.ts`
- `apps/mobile/src/friends/ChatAttachment.tsx`
- `apps/mobile/__tests__/chatAttachment.test.tsx` (mới)
- `docs/nhat-ky/viec/2027-01-01-tua-tin-thoai-chat.md` (mới)

## Đã kiểm gì / Chưa kiểm gì

- **Đã kiểm:** `npx tsc --noEmit -p .` đạt (theo báo cáo người điều phối).
- **Lượt sửa sau chạy Jest đầu (3 ca hỏng / 19 ca):**
  1. `banbeParity.test.tsx` mock `../src/audio/playSample` chỉ có `{ playRemoteAudio, stopSample }` → sửa `ChatAttachment.tsx` kiểm `hasRemoteControls()` / `isInterrupted()` và gọi `playRemoteAudio(url)` đúng 1 tham số khi `startAtMs === 0` (không cần sửa `banbeParity.test.tsx`).
  2. `chatAttachment.test.tsx` (`shows loadFail...`): `allText()` chỉ quét node `'Text'`, bỏ sót `'DetailText'` (được mock là chuỗi `'DetailText'`) → sửa `allText()` quét cả `'Text'` và `'DetailText'`.
  3. `chatAttachment.test.tsx` (`falls back safely...`): lỗi thật ở `playSample.ts` do `const native = NativeModules.CuTitPlayback` giữ cố định lúc nạp module → đổi sang `getNative()` để đọc động `NativeModules.CuTitPlayback`.
- **Chưa kiểm (người điều phối chạy lại):**
  - `npx tsc --noEmit -p .` trong `apps/mobile`
  - `npx jest --maxWorkers=2` trong `apps/mobile`
  - `gradlew :app:assembleDebug` (Android)
  - Build iOS / kiểm chứng máy thật (phát, tạm dừng, phát tiếp, tua, đổi URL ký, TalkBack/VoiceOver, âm thanh khi có cuộc gọi/bài học khác ngắt).

## Vì sao không cần phần quản trị

- Việc này chỉ nâng cấp trình phát và thao tác tua tin thoại ngay trong client RN + module native `CuTitPlayback` cho tính năng chat bạn bè sẵn có. Không thêm tính năng nghiệp vụ, API Gateway, giới hạn, nội dung hay dữ liệu mới nên không phát sinh màn quản trị trong `apps/admin`.
