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

## Còn lại (chưa làm trong lượt này)

| Mục | Lý do / Việc cần làm tiếp |
| --- | --- |
| `ConversationPage`: thanh header gọn kiểu `chat-head`, vòng `Typing` ("đang gõ…"), `ReadBy` ("đã xem"), nút `newBelow` ("Có tin mới ↓"), hàng đợi tin nhắn lỗi/chờ mạng (`PendingBubble`), danh sách thành viên nhóm toàn màn (`GroupInfo`) | Cần tách nhỏ component & giữ tương thích `socialChat.test.tsx`; chưa đụng để tránh phá hành vi gọi/media đang chạy ổn. |
| `CallScreen` / `IncomingCall`: hiệu ứng vòng sóng (`pulse`) khi đổ chuông, chuyển `CallScreen` sang nút icon SVG thay nhãn chữ bên trong vòng tròn, bật/tắt camera & đổi camera & loa ngoài trên RN | Cần kiểm tra native WebRTC/audio route trên thiết bị thật. |
| So ảnh trực quan 390×844 và 320 px / chữ 130% giữa web và Android/iOS | Môi trường Windows không chạy được emulator/Xcode trong lượt này; cần chạy lại CI smoke và đối chiếu ảnh `_ref/`. |
| Thông báo đẩy cuộc gọi/tin nhắn nền, đăng nhập Google native, kiểm chứng email/OTP/Live AI/Camera từ vựng đầu cuối | Cần FCM/APNs, OAuth client và Gateway có nhà cung cấp thật. |
| `apps/mobile/src/more/RoleplaySubScreen.tsx` (chuỗi lỗi kỹ thuật nội bộ `GatewayRequestError`), `apps/mobile/src/friends/strings.ts` (không còn được import), `label` không dùng trong `WHO`/`DRAWER_CATEGORIES`/`TAB_LABELS` | Chưa dọn để giảm phạm vi diff; giao diện thực tế đã gọi `t(...)`. |

## Kết quả kiểm tra

- `apps/mobile`: `npx tsc --noEmit -p .` → thoát `0` (sạch lỗi).
- `apps/mobile`: `npx jest` → thoát `0`, `9 passed / 9 total` bộ test, `86 passed / 86 total` test (có cập nhật mock RN/CuIcon/AvatarCircle trong `__tests__/socialChat.test.tsx`).
- Chưa chạy lại build Gradle/iOS, chưa chạy smoke emulator hay so ảnh thực tế.
