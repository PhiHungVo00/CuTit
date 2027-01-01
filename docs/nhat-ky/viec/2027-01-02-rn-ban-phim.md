# 2027-01-02 — Sửa lỗi bàn phím Android 15 edge-to-edge che ô nhập (apps/mobile)

- **Người thực hiện:** Antigravity (theo yêu cầu sửa tối thiểu, không commit/push)
- **Phạm vi được sửa:** chỉ `apps/mobile/` và `docs/nhat-ky/viec/`
- **Trạng thái:** ĐÃ VIẾT MÃ — CHƯA CHẠY KIỂM THỬ / CHƯA THỬ MÁY ẢO

## 1. Nguyên nhân

- `apps/mobile/android/gradle.properties` bật `edgeToEdgeEnabled=true`, nên `android:windowSoftInputMode="adjustResize"` trong `AndroidManifest.xml` không còn co cửa sổ khi mở bàn phím trên Android 15+.
- Ba màn có `KeyboardAvoidingView` đều đặt `behavior={Platform.OS === 'ios' ? 'padding' : undefined}`, nên Android không né bàn phím.
- Nhiều màn `ScrollView` khác có `TextInput` cũng chưa có cơ chế né bàn phím trên Android.

## 2. Giải pháp dùng chung

Thêm [AppKeyboardAvoidingView.tsx](file:///C:/D/github/CuTit-rn-banphim/apps/mobile/src/ui/AppKeyboardAvoidingView.tsx):

- **iOS:** giữ nguyên `KeyboardAvoidingView behavior="padding"` khi `iosPadding={true}` (mặc định). Với các màn không cần đổi hành vi iOS (hoặc `LoginScreen` đã có `automaticallyAdjustKeyboardInsets`), truyền `iosPadding={false}`.
- **Android:** lắng nghe `keyboardDidShow` / `keyboardDidHide` và đo tọa độ đáy thực tế của khung qua `measureInWindow` (đo lại trong `onLayout` khi khung đổi kích thước), tính phần chồng lấn bằng hàm thuần `computeAndroidKeyboardOverlap`:
  - `overlap = max(0, min(keyboardHeight, containerBottom - keyboardScreenY))`
  - **Không đệm hai lần trên Android cũ:** khi `adjustResize` đã co cửa sổ, `containerBottom <= keyboardScreenY` ⇒ `overlap = 0`.
  - **Trừ đúng thanh `TabBar` và `safeAreaInsets.bottom`:** `TabBar` và `paddingBottom: safeAreaInsets.bottom` nằm ngoài `AppKeyboardAvoidingView` trong `App.tsx`, nên `containerBottom` dừng đúng phía trên phần đó ⇒ phần không bị che tự động được trừ.
  - **Kẹp trong `[0, keyboardHeight]`** để tránh lệch tọa độ (ví dụ trong `Modal`) gây đệm quá tay.
  - Giữ lại `paddingBottom` gốc của style truyền vào (ví dụ `CallView` có `paddingBottom: 22`) khi cộng `overlap`.
  - Guard `Keyboard?.addListener`, `Dimensions?.get`, `StyleSheet?.flatten`, `measureInWindow` để tương thích an toàn với các Jest mock tối giản (ví dụ `groupInfo.test.tsx` không mock `Keyboard`).
  - Có fallback `Dimensions.get('screen').height - height` nếu `endCoordinates.screenY` thiếu hoặc `<= 0`.

## 3. Các tệp và màn đã sửa

### Ba chỗ bắt buộc
1. `apps/mobile/src/friends/SocialChat.tsx` (`ConversationSession`, giữ `testID="social-chat-avoiding"`, không có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
2. `apps/mobile/src/chat/ChatScreen.tsx` (`ChatSessionScreen`, giữ `testID="tutor-chat-avoiding"`, có `TabBar` bên dưới, giữ `keyboardShouldPersistTaps="handled"`).
3. `apps/mobile/src/friends/GroupSheet.tsx` (`Modal` bottom sheet cho đổi tên nhóm & `ReportForm` báo cáo, giữ `keyboardShouldPersistTaps="handled"`).

### Các màn khác có `TextInput` đã rà và sửa (`iosPadding={false}` — chỉ bổ sung cho Android)
4. `apps/mobile/src/screens/LoginScreen.tsx` (bao gồm form đăng nhập/đăng ký và `ForgotPasswordForm` trong `src/auth-ui/`; giữ nguyên `automaticallyAdjustKeyboardInsets` và `keyboardShouldPersistTaps` trên iOS, `handled` trên Android; có `TabBar`).
5. `apps/mobile/src/more/DetailParts.tsx` (`DetailPage` dùng chung, có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`) — sửa một chỗ này bao phủ luôn:
   - `src/more/FeedbackPages.tsx` (báo cáo/góp ý)
   - `src/more/DeleteAccountRoute.tsx` (xóa tài khoản)
   - `src/more/SettingsPages.tsx` + `src/more/AccountSecurity.tsx` (cài đặt tài khoản/bảo mật)
   - `src/profile/DisplayNameScreen.tsx` (đổi tên hiển thị)
   - `src/friends/SocialRoutes.tsx` (`HandleSetup`, `FindFriendPage`, `InvitePage`)
   - `src/friends/SocialChat.tsx` (`InboxPage`, `CreateGroupPage`)
   - `src/more/HelpPages.tsx` (`GuidePage`)
   - `src/more/DailyGoalPage.tsx` (khi mở theo route `/muc-tieu`)
6. `apps/mobile/src/more/RoleplaySubScreen.tsx` (ô soạn tin & nút Gửi phía dưới, không có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
7. `apps/mobile/src/call/CallView.tsx` (bọc `styles.column` để giữ nền gradient/video toàn màn, nâng thanh nhập phía dưới khi `typing === true`, không có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
8. `apps/mobile/src/screens/CallScreen.tsx` (nhánh `ended`/`error` chứa `ReportForm`, không có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
9. `apps/mobile/src/friends/FriendsScreen.tsx` (chứa `InviteCard` `friend-code-input` gần cuối màn & bộ lọc `FriendsPanel`, có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
10. `apps/mobile/src/more/DialectSubScreen.tsx` (ô `dialect-search`, có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
11. `apps/mobile/src/more/CultureSubScreen.tsx` (ô `culture-question` và `culture-search`, có `TabBar`, giữ `keyboardShouldPersistTaps="handled"`).
12. `apps/mobile/src/more/HonorificSubScreen.tsx` (`Modal` drawer chứa `honorific-drawer-search`, bọc `modalBackdrop` và thêm `keyboardShouldPersistTaps="handled"` cho `ScrollView` danh sách).

## 4. Màn chưa chắc / chưa rà hết

- `apps/mobile/src/more/DailyGoalPage.tsx` khi mở trong `PathDialog` (`Modal` từ `HomeScreen`, ô nhập giờ nhắc học dự phòng khi `!canPickStudyReminderTime`) — chưa sửa `PathDialog`.
- `apps/mobile/src/more/HomeScreen.tsx` phần cuối (dòng 801–1605) và một số tệp phụ không đi tới từ nhánh import đã rà (ví dụ `src/update/ForcedUpdate.tsx`, `src/update/UpdatePrompt.tsx`, `src/profile/ProfileNotices.tsx`, `src/profile/ProfileInsights.tsx`, `src/lesson/DailyQuestReview.tsx`) — chưa rà hết vì không chạy được `rg` / `Get-ChildItem`.
- Hành vi `measureInWindow` so với `endCoordinates.screenY` trong `Modal` **không bật** `statusBarTranslucent` (`GroupSheet`, `HonorificSubScreen` drawer) trên máy ảo/máy thật Android 15 cần kiểm chứng trực tiếp; hiện đã kẹp `[0, keyboardHeight]` để không đệm quá tay.
- `SocialChat` và `ChatScreen`: khi `keyboardDidShow` kích hoạt cuộn cuối trước khi `paddingBottom` mới được layout xong, cần kiểm tra trực quan xem tin nhắn cuối có bị sát mép thanh soạn tin không.

## 5. Test Jest đã thêm/sửa

- Thêm mới: `apps/mobile/__tests__/androidKeyboardAvoidance.test.tsx` (unit test `computeAndroidKeyboardOverlap` và `AppKeyboardAvoidingView`: edge-to-edge, trừ `safeAreaInsets.bottom`, trừ `TabBar`, Android cũ `adjustResize` không đệm hai lần, kẹp giá trị, giữ `paddingBottom` gốc, fallback `screenY`, giữ hành vi iOS).
- Sửa: `apps/mobile/__tests__/SocialChat.test.tsx` (bắt sự kiện `Keyboard.addListener`, kiểm tra `chat-scroll` giữ `keyboardShouldPersistTaps="handled"`, `social-chat-avoiding` tăng `paddingBottom` khi bàn phím mở và xóa khi ẩn).
- Sửa: `apps/mobile/__tests__/groupInfo.test.tsx` (kiểm tra `ScrollView` trong `GroupSheet` giữ `keyboardShouldPersistTaps="handled"` và giữ nguyên việc không mock `Keyboard` để kiểm guard).

## 6. Trạng thái kiểm tra

- **Đã viết mã:** Có (các tệp nêu trên).
- **Chưa chạy được `jest` / `typecheck` / `rg` / `git status` / `git diff`:** lệnh `run_command` bị chặn bởi quy tắc quyền của môi trường.
- **Chưa thử trên máy ảo / máy thật:** chưa kiểm trực tiếp Android 15 (`edgeToEdgeEnabled=true`), Android cũ (`adjustResize`), và iOS.

Lệnh đề xuất người dùng chạy tại máy:
```bash
pnpm --filter vn.edu.uit.becutit.rn test
pnpm --filter vn.edu.uit.becutit.rn typecheck
```

## Rà lại (phiên điều phối)
- Thu hẹp còn khung có ô soạn cố định ở đáy: `SocialChat`, `ChatScreen`, `GroupSheet`, `CallView`. Đã hoàn lại thay đổi ở `LoginScreen`, các màn `more/`, `CallScreen`, `FriendsScreen` (do luồng khác giữ); các màn cuộn đó CHƯA sửa, các ghi chú phía trên về chúng không còn đúng.
