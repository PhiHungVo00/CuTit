# Nhật ký: App React Native kẹt khi phiên đăng nhập hết hạn

- **Ngày:** 2027-01-01
- **Nhánh:** `claude/rn-goi-chat-20270101`
- **Người thực hiện:** Phiên Antigravity (Gemini Helium High)

## Lỗi đã xác định

1. **`apps/mobile/src/screens/LoginScreen.tsx`:**
   - `signedIn = user?.kind === 'account'` bỏ qua `blockedReason`, nên khi `session.blockedReason()` là `'signed_out'` hoặc `'merged_elsewhere'`, màn đăng nhập vẫn hiện trạng thái "Đã đăng nhập · Tài khoản" thay vì form đăng nhập kèm thông báo hết hạn/gộp ở máy khác.
   - Khi mở app mới (chưa gọi mạng lần nào nên `blockedReason()` trong RAM còn là `null`), `LoginScreen` không thăm dò bằng `session.getToken()` như bản web (`apps/mfe-learner/src/account/AuthScreen.tsx`).
   - Khi `onUserChange` báo phiên bị chặn lúc màn đang mở, thông báo trạng thái cũ (`notice`) chưa được dọn.
   - `showSession` chưa cập nhật lại `blockedReason` từ `session.blockedReason()`.
2. **`apps/mobile/src/sync/syncEngine.ts`:**
   - Khi `requestSignOut(false)` trả `false`, `rec.signOut` được lưu lại. Nếu người dùng đăng nhập lại đúng tài khoản đó (`signInKeepingLocal`, `finishRestoredSignIn`, hoặc sự kiện `signed-in` / `merged` / `recovered` trong `startAccountSync`), `rec.signOut` không bị hủy nên lần `flush()` thành công kế tiếp sẽ gọi `finishSignOut()` và đăng xuất người dùng ngay sau khi vào lại.
   - Về `needsLocalChoice()`: khi phiên bị chặn là **khách** (`kind: 'guest'`), `guestOwnsLocal(user)` đúng nên `needsLocalChoice()` đã trả `true` nếu có tiến độ học. Khi phiên bị chặn là **tài khoản thật A** (`kind: 'account'`), `guestOwnsLocal(user)` cố ý trả `false` (theo bất biến cô lập chủ dữ liệu của `syncEngine.ts`: chỉ dữ liệu của khách mới được gộp sang tài khoản). Nếu người dùng đăng nhập sang tài khoản thật B, `markOwnerConflict()` cách ly toàn bộ `outbox` và dữ liệu học của A (`owner: 'account-a'`, `ownerConflict: true`), không trộn sang B và không làm mất dữ liệu chưa đồng bộ của A. Chưa mở rộng `guestOwnsLocal` cho `account` vì `LoginScreen` gọi `needsLocalChoice()` trước khi biết `userId` đích (sẽ hiện hộp gộp sai khi đăng nhập lại đúng tài khoản A, và có nguy cơ trộn/xóa dữ liệu giữa hai tài khoản thật).
3. **`apps/mobile/src/friends/useIncomingCall.ts`:**
   - Khi `session.info()` hoặc `social.getSocialMe()` lỗi tạm thời, hook chỉ nuốt lỗi và không tạo socket cho tới khi app ra nền rồi vào lại.
   - Khi `session.blockedReason()` đang khác `null`, vẫn gọi `session.info()` / `social.getSocialMe()` không cần thiết.

## Cách sửa

1. **`apps/mobile/src/screens/LoginScreen.tsx`:**
   - Thêm helper `readBlockedReason()` (có optional chaining để tương thích mock tối giản).
   - Đặt `const signedIn = user?.kind === 'account' && blockedReason === null;`.
   - Trong `useEffect`, nếu có `info` và chưa bị chặn thì thăm dò không chặn UI bằng `session.getToken()` (bọc `try/catch` như web) rồi đọc lại `blockedReason`.
   - Trong `onUserChange`, cập nhật `blockedReason` và xóa `notice` cũ khi bị chặn.
   - Trong `showSession`, đọc lại `blockedReason` sau khi cập nhật `user`.
   - Sửa `AuthHero` `intro` khớp web: chỉ hiện `authGuestHint` khi không bị chặn và chưa phải tài khoản thật.
2. **`apps/mobile/src/sync/syncEngine.ts`:**
   - Thêm helper `cancelPendingSignOutFor(userId)` gọi `cancelSignOut()` khi `!revokingSession && rec.signOut?.userId === userId`.
   - Gọi helper này khi đăng nhập hoàn tất (không phải `needs_merge` và không đang chờ `restorable`) trong `signInKeepingLocal`, và trong `finishRestoredSignIn()`.
   - Trong `startAccountSync()` (`session.onUserChange`), khi nhận `signed-in` / `merged` / `recovered` và `!revokingSession`: nếu trùng `rec.signOut.userId` thì xóa `rec.signOut` và lưu lại trước khi `schedule(0)` chạy `flush()` (kể cả khi `loadAll()` chưa xong lúc sự kiện đến).
   - Giữ nguyên `guestOwnsLocal` / `needsLocalChoice` để bảo toàn bất biến cô lập dữ liệu giữa hai tài khoản thật.
3. **`apps/mobile/src/friends/useIncomingCall.ts`:**
   - Thêm thử lại có giới hạn `RETRY_DELAYS_MS = [2000, 5000, 15000]` (tối đa 3 lần thử lại sau lần đầu).
   - Dùng `appActive` (theo `AppState.currentState` và listener `change`) và `clearRetry()` để hủy timer khi unmount, đổi tài khoản/revision, hoặc ra nền; đặt lại ngân sách thử lại khi quay về foreground.
   - Bỏ qua gọi khi `session.blockedReason?.()` khác `null`.
   - Giữ chốt `running || socket || controller.signal.aborted || !appActive` để không bao giờ tạo hai socket.
   - Không thử lại với trường hợp không tạm thời (`user.kind !== 'account'`, `chatAvailable === false`, `ineligible`, `blockedReason`).

## Tệp đã tạo / sửa

- Sửa: `apps/mobile/src/screens/LoginScreen.tsx`
- Sửa: `apps/mobile/src/sync/syncEngine.ts`
- Sửa: `apps/mobile/src/friends/useIncomingCall.ts`
- Tạo: `apps/mobile/__tests__/loginExpired.test.tsx`
- Tạo: `apps/mobile/__tests__/syncExpiredSignOut.test.ts`
- Tạo: `apps/mobile/__tests__/useIncomingCallRetry.test.tsx`
- Tạo: `docs/nhat-ky/viec/2027-01-01-rn-phien-het-han.md`

## Đã kiểm / chưa kiểm

- **Đã kiểm (đọc mã tĩnh):**
  - Đối chiếu `LoginScreen.tsx` với `apps/mfe-learner/src/account/AuthScreen.tsx`, `AccountNotice.tsx`, `packages/api-client/src/session/core.ts`, `loginMerge.test.tsx`, `loginKeyboard.test.tsx`.
  - Đối chiếu `syncEngine.ts` với `syncEngine.test.ts` (giữ nguyên tương thích mock `session` không có `blockedReason` và test `pending sign-out remains bound to its old owner...`).
  - Đối chiếu `useIncomingCall.ts` với `useInboxRealtime.ts` và mock của Jest.
- **Chưa kiểm (chưa chạy lệnh):**
  - Môi trường hiện tại chặn toàn bộ lệnh shell (`run_command` bị từ chối bởi deny rule cấu hình sẵn), nên chưa chạy được `jest`, `tsc --noEmit`, `eslint`, `git status` hay kiểm thử trên máy ảo Android.
  - Cần chủ dự án / phiên có quyền shell chạy kiểm:
    - `pnpm --filter vn.edu.uit.becutit.rn test` (hoặc `jest` cho `loginExpired`, `loginMerge`, `loginKeyboard`, `syncExpiredSignOut`, `syncEngine`, `useIncomingCallRetry`)
    - `pnpm --filter vn.edu.uit.becutit.rn typecheck`
    - `pnpm --filter vn.edu.uit.becutit.rn lint`
    - Tái hiện lại trên máy ảo Android: hết hạn refresh 401 -> bấm "Đăng nhập" trên biểu ngữ -> đăng nhập lại -> biểu ngữ tắt, không bị tự đăng xuất, chat và cuộc gọi đến hoạt động lại.

## Rà lại sau khi bàn giao (phiên điều phối)
- Sửa ca test `syncExpiredSignOut` (phiên phải bị chặn trước khi đồng bộ lần đầu thì đăng xuất mới chờ).
- `tsc --noEmit` sạch; toàn bộ Jest của `apps/mobile` đạt 875, bỏ qua 5.
- Lỗi đã tái hiện trên máy ảo trước khi sửa. Bản đã sửa CHƯA chạy trên máy ảo.
