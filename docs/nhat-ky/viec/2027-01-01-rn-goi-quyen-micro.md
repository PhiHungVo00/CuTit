# Sửa lỗi cuộc gọi bạn bè tự cúp khi hiện hộp xin quyền micro trên Android

- **Người/phiên thực hiện:** Phiên Gemini Helium (High)
- **Phạm vi:** Chỉ sửa `apps/mobile` và ghi nhật ký tại `docs/nhat-ky/viec/`; không commit/push.

## Nguyên nhân
Khi bấm "Bắt đầu gọi" lần đầu trên Android, `PermissionsAndroid.requestMultiple` mở hộp xin quyền làm Activity `onPause`, React Native phát sự kiện `AppState` `'background'`. Trước đây `useTrialCall` gọi `trial.hangUp()` ngay khi nhận `'background'`, khiến cuộc gọi kết thúc trước khi người dùng kịp dùng.

## Tệp đã sửa / thêm
- `apps/mobile/src/call/useTrialCall.ts`:
  - Theo dõi trạng thái chờ quyền qua `requestingPermission`, cờ `pendingBackground` và hẹn giờ `backgroundTimer` (`PERMISSION_RESUME_GRACE_MS = 1_000` ms).
  - Thêm `onAppState(state: AppStateStatus)` trên bộ điều khiển cuộc gọi và chuyển `AppState.addEventListener('change', ...)` sang gọi hàm này.
  - Khi đang chờ `PermissionsAndroid.requestMultiple`, sự kiện `'background'` không cúp máy mà chỉ đánh dấu `pendingBackground = true`.
  - Khi `requestMultiple` kết thúc (`.finally`), nếu trước đó có `'background'` và cuộc gọi vẫn đang hiện hành (`isCurrent(call)`), chờ `1_000` ms thay vì kiểm `AppState.currentState` ngay lập tức (vì `requestMultiple` có thể trả kết quả trước khi `AppState` quay lại `'active'`).
  - Nhận `'active'` sẽ hủy hẹn giờ và xóa cờ `pendingBackground`; nếu hết thời gian chờ mà `AppState.currentState === 'background'` thì cúp máy (`finish('ended', socialCallMessages.t('call.endedHangup'))`).
  - Khi không chờ hộp quyền, `'background'` vẫn cúp máy ngay.
  - Gọi `clearBackgroundCheck()` ở `finish()`, nhánh từ chối quyền trong `handleMediaError()`, `close()`, và khi nhận `'active'` để không để lại hẹn giờ.
- `apps/mobile/__tests__/useTrialCall.test.tsx`:
  - Thêm 4 ca kiểm thử Jest:
    1. Cho quyền micro và `requestMultiple` trả kết quả trước khi `AppState` quay lại `'active'` → cuộc gọi tiếp tục, không gửi `call.leave`.
    2. Rời app khi không có hộp quyền → cúp máy ngay và gửi `call.leave`.
    3. Rời app thật trong lúc hộp quyền đang mở (`requestMultiple` trả kết quả nhưng `AppState` vẫn `'background'`) → chờ hết khoảng trễ rồi cúp máy và gửi `call.leave`.
    4. `hangUp()` hoặc unmount khi hẹn giờ chờ `'active'` đang chạy → không còn hẹn giờ (`jest.getTimerCount() === 0`).

## Đã kiểm / chưa kiểm
- **Đã kiểm:** Đọc và rà soát tĩnh mã nguồn `apps/mobile/src/call/useTrialCall.ts` và tệp test mới `apps/mobile/__tests__/useTrialCall.test.tsx`.
- **Chưa kiểm:** Chưa chạy được Jest (`pnpm --dir apps/mobile test`), `tsc --noEmit` hay ESLint và chưa chạy lại trên máy ảo Android vì công cụ chạy lệnh shell (`run_command`) bị quy tắc môi trường chặn (`Permission denied for unsandboxed(...)`).
