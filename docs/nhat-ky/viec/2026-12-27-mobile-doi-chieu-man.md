# Đối chiếu màn React Native với web điện thoại (lượt bổ sung)

- Ngày: 27/12/2026 · Phạm vi: chỉ `apps/mobile` (không sửa `apps/mobile/scripts`, không sửa `.github`) và tệp nhật ký này. Không commit/push.
- Giữ nguyên toàn bộ `testID` và chuỗi tiếng Việt mà `emulator-smoke.mjs` và `call-smoke.mjs` dùng.

## Bảng đối chiếu — Đã sửa

| Nhóm / Màn | Chỗ thiếu hoặc lệch so với web | Đã sửa |
| --- | --- | --- |
| Cuộc gọi đến (`App.tsx`) | Modal nền tối kèm `DetailCard` khác mẫu web | Chuyển sang màn toàn phần kiểu iMessage theo `cu-call.css` (nền `canvas`, tên lớn 34px, trạng thái 20px, avatar tròn xanh `zoneFriends` viền trắng, hai nút tròn đỏ/xanh 96px có icon điện thoại và nhãn dưới). |
| Màn gọi bạn bè (`CallScreen.tsx`) | Thanh điều khiển nằm trong hộp viên thuốc, avatar nhỏ, nút gọi đến chưa đúng cỡ `big`, thiếu nút quay lại tròn trên cùng | Căn theo `cu-call.css`: nút quay lại tròn góc trên trái, tên + chip trạng thái ở trên, avatar tròn lớn viền trắng giữa màn, nút tròn `roundBtn` / `roundBtnBig`, màu từ chối `#d8453b`, giữ nguyên `call-status`, `call-stats`, `call-accept`, `call-hangup`, `call-friend-*`. |
| Hộp thư (`SocialChat.tsx` › `InboxPage`) | Chỉ là danh sách `DetailButton`; thiếu thanh icon thao tác, ô tìm hội thoại, avatar, preview theo loại tin, giờ/ngày, badge chưa đọc, trạng thái rỗng/tải/lỗi có Cu Tít | Dựng lại theo `ConversationList.tsx` & `cu-social.css`: 4 nút tròn (Quay lại, Quyền riêng tư, Tạo nhóm, Thêm bạn), ô tìm có bỏ dấu tiếng Việt + nút xóa + đếm kết quả, hàng hội thoại (avatar/icon nhóm, tên đậm khi chưa đọc, preview `image`/`voice`/`system`/`recalled`/`noMessages`, giờ/ngày theo `lang`, badge `99+`), trạng thái rỗng/tải/lỗi với Cu Tít (`ngu`/`suy-nghi`/`buon`), nút `list.requests`. |
| Chat / Nhóm / Báo cáo (`SocialChat.tsx`) | Trạng thái rỗng chỉ là chữ; màu bóng chat lệch `cu-social.css`; còn nhiều chuỗi tiếng Việt cứng thay vì `t()`/`tg()` | Dùng `cutit-ngu.webp` cho `chat.empty`; bóng chat người kia `zoneFriends`, của mình `surface2`; thay toàn bộ chuỗi cứng trong `InboxPage`, `CreateGroupPage`, `FriendPicker`, `ConversationPage`, `ReportPanel`, `GroupPanel` bằng khóa `socialFullMessages`/`socialGroupMessages`; sửa `ref` ô tìm theo RN 0.88 (`ComponentRef<typeof TextInput>`). |
| Đính kèm chat (`ChatAttachment.tsx`) | Dùng chuỗi tiếng Việt cứng thay vì khóa `media.*` | Dùng trực tiếp `t('media.imageAlt')`, `t('media.loadFail')`, `t('media.play')`. |
| Cổng / Tìm bạn / Mã mời (`SocialRoutes.tsx`) | Danh sách lời mời rỗng/lỗi chỉ là chữ; thiếu xử lý mã lỗi `request_limit`, `already_friends`, `self_invite`, `friend_limit`, `handle_taken`, `handle_cooldown`, `offline` | Dùng `GateEmpty` (Cu Tít `ngu`/`buon`) cho rỗng/lỗi lời mời; bổ sung đủ mã lỗi theo `FindFriend.tsx` / `Invite.tsx` trên web; sửa dấu `{}` ở callback lỗi `setHandle`. |
| Bài học (`LessonScreen.tsx`, `buildExercise.ts`) | Chưa đổi `unit.title`, `lesson.title`, `next.title` và `toneName` sang `titleEn`/`nameEn` khi chọn English; `PendingCard` thiếu dòng gợi ý + link `/cai-dat/hoc`; `SummaryCard` thiếu dòng `draftContent` khi `!unit.reviewed` | Dùng `titleEn` khi `lang === 'en'`, thêm tham số `lang` cho `toneName`, thêm `pendingSettings` + link `pendingSettingsLink` (`/cai-dat/hoc`), hiện `draftContent` khi `!unit.reviewed`. |
| Kiểm tra vượt cấp (`TestOutScreen.tsx`) | Chưa đổi `unit.title` sang `titleEn` khi chọn English | Dùng `unitTitle = lang === 'en' ? unit.titleEn : unit.title`. |
| Ôn tập (`ReviewScreen.tsx`) | `weakName` chưa đổi sang `nameEn` khi chọn English | Dùng `lang === 'en' ? weakRef.nameEn : weakRef.name`. |
| Hồ sơ khách vs đã đăng nhập (`ProfileScreen.tsx`, `i18n/messages.ts`) | Không lắng nghe `session.onUserChange` nên dễ giữ trạng thái cũ sau đăng nhập/đăng xuất; đếm từ đã thuộc dùng `intervalDays >= 6` lệch web (`repetitions >= 3`); thiếu số ít `daysOne` | Đăng ký `session.onUserChange` để tải lại hồ sơ/avatar/trạng thái khách; đổi sang `card.repetitions >= 3`; thêm `daysOne` vào `settingsMessages`. |
| Đăng nhập (`LoginScreen.tsx`) | Khi đã đăng nhập (`user.kind === 'account'`) dòng "Loại tài khoản" lại hiển thị `t('guestAcctTitle')` | Đổi thành `'Account'` / `'Tài khoản'`, giữ nguyên `'Đã đăng nhập · Tài khoản'`, `'Phiên đăng nhập hợp lệ.'`, `'Mã khôi phục'`. |
| Rò rỉ tiếng Việt khi chọn English | Chuỗi cứng tiếng Việt ở `App.tsx` (`SCREEN_TITLES`), `auth/session.ts`, `call/useTrialCall.ts`, `audio/playSample.ts`, `remote/RemoteExerciseHost.tsx`, `screens/RemoteScreen.tsx`, `screens/RecordScreen.tsx`, `record/usePcmRecorder.ts`, `more/DrillSubScreen.tsx` (prompt lưu lịch sử) | Chuyển sang khóa `socialCallMessages` hoặc nhánh theo `getUiLanguage()` / `useUiLanguage()`. |

## Bảng đối chiếu — Đã sửa (lượt 2)

| Nhóm / Màn | Chỗ thiếu hoặc lệch so với web | Đã sửa |
| --- | --- | --- |
| `ConversationPage` (`SocialChat.tsx`, `ConversationParts.tsx`, `GroupInfoScreen.tsx`) | Dùng `DetailPage` header lớn, thiếu `Typing`, `ReadBy`, `newBelow`, hàng đợi `PendingBubble`, `GroupInfo` toàn màn | Dựng lại theo `ConversationScreen.tsx` & `cu-social.css`: header gọn `.chat-head` (44×44 nút tròn quay lại, gọi thoại/video, info nhóm, menu an toàn DM); `SystemLine` theo `systemText.ts`; `TypingStrip` lắng nghe khung `typing` (nhóm ≤ 50, tự tắt sau 4s); `ReadByButton` tải lười sau tin cuối của mình trong nhóm; nút `chat-new-below` ("Có tin mới ↓") khi cuộn lên (`NEAR_BOTTOM = 80`); `PendingMessageBubble` (đang gửi/lỗi/gửi lại/bỏ, đủ mã lỗi) + giữ bản nháp trong RAM; `GroupInfoScreen` toàn màn (đổi tên, thêm/xóa/phân quyền thành viên + xác nhận inline, tắt/bật thông báo nhóm lớn ≥ 200, rời nhóm chọn người kế nhiệm). |
| `CallScreen` (`CallStage.tsx`, `CallScreen.tsx`, `useTrialCall.ts`, `nativeMedia.ts`, `CallAudioModule.kt`, `CallAudioPackage.kt`, `MainApplication.kt`) | Thiếu vòng sóng `pulse`, nút còn hiện nhãn chữ trong vòng tròn, thiếu bật/tắt camera, đổi camera và loa ngoài | Tách `CallStage.tsx` theo `cu-call.css`: `PulseRings` (2 vòng lệch 1.2s, tôn trọng `reduceMotion`) khi gọi/đổ chuông/kết nối, `CallCtl` icon SVG đặc kèm nhãn dưới (`68px` / `96px`); thêm `CallAudioModule` (`CuTitCallAudio` qua `AudioManager` Android 12+ `setCommunicationDevice` / fallback `isSpeakerphoneOn`, tự trả lại khi kết thúc), `toggleCameraTrack`, `switchCameraTrack` (`_switchCamera`), nút `call-speaker`, `call-camera`, `call-flip-cam`, giữ nguyên `call-status`, `call-stats`, `call-accept`, `call-hangup`, `call-friend-*`. |
| Test Jest (`socialChat.test.tsx`, `callScreen.test.tsx`) | Thiếu test cho phần mới | Cập nhật `socialChat.test.tsx` (giữ test hủy ghi âm khi chuẩn bị + thêm test header gọn, `PendingBubble` lỗi/gửi lại, `TypingStrip`, `ReadByButton`, `GroupInfoScreen`, `chat-new-below`); thêm `callScreen.test.tsx` (vòng sóng khi đổ chuông, nút icon, mute/speaker/camera/flip/hangup, helper `nativeMedia`). |

## Còn lại (chưa làm trong lượt này)

| Mục | Lý do / Việc cần làm tiếp |
| --- | --- |
| Modal cuộc gọi đến inline trong `apps/mobile/App.tsx` | Chưa sửa để tuân thủ phạm vi chỉ sửa `apps/mobile/src`, `android/`, `__tests__` và nhật ký; có thể chuyển sang dùng `CallStage` (`ring`) khi được phép chạm `App.tsx`. |
| So ảnh trực quan 390×844 và 320 px / chữ 130% giữa web và Android/iOS | Môi trường Windows không chạy được emulator/Xcode trong lượt này; cần chạy lại CI smoke (`call-smoke.mjs`, `emulator-smoke.mjs`) và đối chiếu ảnh `_ref/`. |
| Kiểm thử phần cứng loa ngoài/đổi camera trên thiết bị thật | Đã biên dịch Kotlin và pass Jest mock; cần chạy smoke trên máy thật/emulator để xác nhận route âm thanh và camera trước/sau. |
| Thông báo đẩy cuộc gọi/tin nhắn nền, đăng nhập Google native, kiểm chứng email/OTP/Live AI/Camera từ vựng đầu cuối | Cần FCM/APNs, OAuth client và Gateway có nhà cung cấp thật. |
| `apps/mobile/src/more/RoleplaySubScreen.tsx` (chuỗi lỗi kỹ thuật nội bộ `GatewayRequestError`), `apps/mobile/src/friends/strings.ts` (không còn được import), `label` không dùng trong `WHO`/`DRAWER_CATEGORIES`/`TAB_LABELS` | Chưa dọn để giảm phạm vi diff; giao diện thực tế đã gọi `t(...)`. |

## Kết quả kiểm tra

- Lượt 1:
  - `apps/mobile`: `npx tsc --noEmit -p .` → thoát `0`.
  - `apps/mobile`: `npx jest` → thoát `0`, `9 passed / 9 total` bộ test, `86 passed / 86 total` test.
- Lượt 2:
  - `apps/mobile`: `npx tsc --noEmit -p .` → thoát `0` (sạch lỗi).
  - `apps/mobile`: `npx jest` → 9 bộ (89 test, gồm `socialChat.test.tsx`) xanh ở lượt đầy đủ; `callScreen.test.tsx` (3 test) xanh sau khi sửa cú pháp mock `Animated.Value` → tổng `10/10` bộ, `92/92` test.
  - `apps/mobile/android`: `.\gradlew.bat :app:compileDebugKotlin --no-daemon` (JDK 21 `C:\Program Files\Microsoft\jdk-21.0.13.21-hotspot`, SDK `%LOCALAPPDATA%\Android\Sdk`) → `BUILD SUCCESSFUL` (3 cảnh báo deprecated nhỏ ở `CallAudioPackage.kt`).
  - Chưa chạy smoke emulator/thiết bị thật hay so ảnh `_ref/`.
