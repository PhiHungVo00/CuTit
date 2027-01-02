# Sửa bàn phím Android che ô nhập ở các màn cuộn và dải ngoại tuyến kẹt dù có Wi-Fi

- **Ngày:** 2027-01-02
- **Issue nhận việc:** #654 (phiên Claude giữ, phiên Gemini Helium (High) thực hiện hộ trong worktree `CuTit-rn-may-codex`)
- **Phạm vi:** Chỉ đọc và sửa tệp trong worktree; không commit, không push, không mở PR/issue, không chạy lệnh kiểm thử, không cài app lên thiết bị.

## 1. Đã làm

### Việc 1: Né bàn phím Android (edge-to-edge) và cuộn ô đang focus vào vùng nhìn thấy
- Mở rộng thành phần dùng chung `apps/mobile/src/ui/AppKeyboardAvoidingView.tsx`:
  - Giữ nguyên `computeAndroidKeyboardOverlap` và `AppKeyboardAvoidingView` (tương thích ngược với PR #649).
  - Thêm hàm thuần `computeScrollOffsetForFocusedInput` để tính offset cuộn dọc sao cho ô nhập đang focus nằm gọn phía trên bàn phím (chừa lề 20px, ưu tiên đầu ô khi ô cao hơn vùng nhìn thấy, trả `null` nếu đã đủ chỗ).
  - Thêm `AndroidKeyboardScrollContext`, hook `useRevealFocusedInput`, `KeyboardAwareTextInput` và `AppKeyboardAvoidingScrollView` (`forwardRef` về `ScrollView`).
  - Trên iOS với `iosPadding={false}`: trả thẳng `<ScrollView>` nguyên gốc để không đổi hành vi hay cây view cũ.
  - Trên Android: đo chồng lấn để đệm đáy (`avoidKeyboard={true}`) và cuộn ô đang focus (`TextInput.State.currentlyFocusedInput()`) vào vùng thấy được khi `keyboardDidShow`, khi `ScrollView` đổi layout lúc bàn phím mở, và khi đổi ô focus lúc bàn phím đã mở. Có kiểm tra `measureLayout` để bỏ qua nếu ô đang focus thuộc `Modal` khác.
- Áp dụng cho các màn và hộp thoại còn thiếu (giữ nguyên `keyboardShouldPersistTaps="handled"` và giữ nguyên hành vi iOS):
  - `apps/mobile/src/screens/LoginScreen.tsx`: `AppKeyboardAvoidingScrollView` (`iosPadding={false}`, giữ nguyên `automaticallyAdjustKeyboardInsets`, `keyboardShouldPersistTaps`, `keyboardDismissMode` cho iOS).
  - `apps/mobile/src/auth-ui/AuthParts.tsx`: `AuthField` chuyển tiếp `onFocus`/`onBlur` và gọi `useRevealFocusedInput()` (bao phủ cả `ForgotPasswordForm`).
  - `apps/mobile/src/more/DetailParts.tsx`: `DetailPage` dùng `AppKeyboardAvoidingScrollView` (`iosPadding={false}`); `DetailField` gọi `useRevealFocusedInput()`.
  - `apps/mobile/src/more/WebControls.tsx`: `WebField` gọi `useRevealFocusedInput()` (bao phủ ô nhập trong `DetailPage` như màn góp ý).
  - `apps/mobile/src/more/RoleplaySubScreen.tsx`: `AppKeyboardAvoidingScrollView` (`iosPadding={false}`, giữ nguyên `ref`, `onScroll`, `scrollEventThrottle`, `tourTargetScroller`); `RoleplaySession` gọi `revealFocusedInput` ở `roleplay-input`.
  - `apps/mobile/src/more/DialectSubScreen.tsx`: `AppKeyboardAvoidingScrollView` (`iosPadding={false}`) và `KeyboardAwareTextInput` cho `dialect-search`.
  - `apps/mobile/src/more/CultureSubScreen.tsx`: `AppKeyboardAvoidingScrollView` (`iosPadding={false}`, giữ `ref`) và `KeyboardAwareTextInput` cho `culture-question`, `culture-search`.
  - `apps/mobile/src/more/HonorificSubScreen.tsx`: bọc `styles.drawer` trong `Modal` bằng `AppKeyboardAvoidingView` (`iosPadding={false}`), thêm `keyboardShouldPersistTaps="handled"` cho `ScrollView` danh sách cặp xưng hô.
  - `apps/mobile/src/screens/CallScreen.tsx` & `apps/mobile/src/friends/ReportForm.tsx`: trạng thái kết thúc/lỗi có form báo cáo dùng `AppKeyboardAvoidingScrollView` (`iosPadding={false}`), `report-note` gọi `useRevealFocusedInput()`.
  - `apps/mobile/src/shell/PathSheets.tsx` (`PathDialog`), `apps/mobile/src/screens/HomeScreen.tsx` (`sheetScroll`), `apps/mobile/src/more/DailyGoalPage.tsx`: `PathDialog` bọc khung ngoài bằng `AppKeyboardAvoidingView` (`iosPadding={false}`); `sheetScroll` trong `HomeScreen` dùng `AppKeyboardAvoidingScrollView` (`iosPadding={false}`, `avoidKeyboard={false}`) để không đệm đôi; ô nhập giờ trong `GoalPanel` gọi `useRevealFocusedInput()`.

### Việc 2: Dải "ngoại tuyến" kẹt dù có Wi-Fi
- Đã đối chiếu mã nguồn và xác nhận đúng nguyên nhân:
  - `apps/mobile/src/notifications/useInbox.ts` gọi `setOnlineStatus(false)` cả khi lỗi chỉ là `timeout`.
  - `apps/mobile/src/notifications/inbox.ts` lấy lỗi đầu tiên có `kind` là `offline` hoặc `timeout` nên không ưu tiên phân biệt rõ giữa `offline` và `timeout`.
  - `apps/mobile/src/shell/ServiceNotice.tsx` không tự hỏi lại Gateway khi một nguồn khác chuyển trạng thái sang ngoại tuyến, nên dải có thể kẹt theo `checkAfterSec` (mặc định 6 giờ).
- Đã sửa:
  - `apps/mobile/src/shell/networkStatus.ts`: thêm `isOsOffline()` (chỉ trả `true` khi NetInfo báo rõ `isConnected === false`, không coi `unknown`/`null` là mất mạng; giữ nguyên `reachabilityShouldRun: () => false`, không thêm URL bên thứ ba).
  - `apps/mobile/src/shell/ServiceNotice.tsx`: khi trạng thái chuyển `false -> true` sang ngoại tuyến từ bất kỳ nguồn nào trong lúc `!isOsOffline()`, hỏi lại Gateway ngay (hoặc đặt `recheckPending` nếu đang có request bay) và thử lại theo nhịp `5s → 15s → 30s` (lặp `30s`) cho tới khi thành công thì gỡ dải và đặt lại lịch `checkAfterSec`. Dùng `selfOfflineRef` để tránh lặp ngay do chính `catch` của `ServiceNotice` bật offline. Khi `isOsOffline()` là `true`, không dò lại theo nhịp ngắn. Khi `syncOffline` bật trong lúc đang offline sẵn thì vẫn dò lại.
  - `apps/mobile/src/notifications/useInbox.ts`: chỉ gọi `setOnlineStatus(false)` khi lỗi có `kind === 'offline'`, không gọi khi `kind === 'timeout'`; màn thông báo vẫn hiển thị trạng thái `offline` riêng của nó.
  - `apps/mobile/src/notifications/inbox.ts`: khi cả 4 nguồn đều thất bại với `offline`/`timeout`, ưu tiên ném lỗi `offline` nếu có; chỉ khi toàn `timeout` mới ném lỗi `timeout`.

## 2. Test đã thêm / cập nhật
- `apps/mobile/__tests__/AppKeyboardAvoidingView.test.tsx` (mới): kiểm tra `computeAndroidKeyboardOverlap`, `computeScrollOffsetForFocusedInput`, hành vi iOS `iosPadding={true|false}`, `AppKeyboardAvoidingScrollView` trên Android (đệm đáy + cuộn ô đang focus + đổi ô khi bàn phím đang mở + `measureLayout` lỗi khi ô thuộc Modal khác + reset khi ẩn bàn phím).
- `apps/mobile/__tests__/ServiceNotice.test.tsx` (cập nhật): kiểm tra nguồn khác đặt offline khi Wi-Fi bật thì hỏi lại ngay và thử lại `5s → 15s → 30s` tới khi gỡ dải; lỗi offline từ chính `ServiceNotice` không lặp ngay; không dò nhịp ngắn khi OS báo mất mạng; vẫn thử lại nhịp ngắn khi đang offline và Gateway trả `timeout`.
- `apps/mobile/__tests__/networkStatus.test.ts` (cập nhật): thêm kiểm tra `isOsOffline()`.
- `apps/mobile/__tests__/useInbox.test.ts` (mới): kiểm tra `loadInbox` phân biệt `timeout`/`offline`/lẫn lỗi; `useInbox` gặp `timeout` không gọi `setOnlineStatus(false)`, gặp `offline` có gọi, gặp lỗi server báo `error` và không bật dải ngoại tuyến.
- `apps/mobile/__tests__/CallScreen.test.tsx` (cập nhật): bổ sung mock `Dimensions`, `Keyboard`, `KeyboardAvoidingView`, `Platform`, `StyleSheet.flatten`, `TextInput` để tương thích với `AppKeyboardAvoidingScrollView`.

## 3. Tệp KHÔNG đụng
- Không sửa bất kỳ tệp nào thuộc PR #643: `apps/mobile/src/friends/{FriendDiscovery,FriendSearch,InviteCard,SocialRoutes,FriendsScreen,FriendsPanel}.tsx`, `apps/mobile/src/i18n/social.ts`.

## 4. Đã kiểm / Chưa kiểm
- **Đã kiểm (bằng đọc mã thủ công):** rà lại toàn bộ import, kiểu TypeScript, số lần replace, logic `selfOfflineRef`, trường hợp iOS `iosPadding={false}`, `measureLayout` giữa Modal và nền, và toàn bộ mock/assertion trong các tệp Jest đã sửa/tạo.
- **Chưa kiểm (do yêu cầu phiên chỉ đọc/sửa tệp, không chạy lệnh):** chưa chạy `jest`, `tsc --noEmit`, `eslint`, build Android/iOS, và chưa kiểm trên máy thật Android edge-to-edge / Wi-Fi thật. Phiên điều phối sẽ tự chạy kiểm tra.

## Bổ sung: thanh tab nổi trên bàn phím

- Thấy trên POCO (Android 17): mở bàn phím thì thanh 5 tab nổi trên bàn phím, mất nhãn.
- `apps/mobile/src/shell/TabBar.tsx`: Android ẩn thanh tab khi bàn phím mở; iOS giữ nguyên.
- Test `__tests__/tabBarKeyboard.test.tsx` (3 đạt), tsc, eslint đạt. Chưa thử lại trên máy.
