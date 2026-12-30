# Nhật ký: Đồng bộ app React Native theo bảng đối chiếu `hoso.md` (30/12/2026)

- **Nhánh:** `claude/project-thread-3b1b7e-db-hoso` (tách từ `origin/main`)
- **Phạm vi sửa:** chỉ trong `apps/mobile/` và tệp nhật ký này. Không sửa web, `packages/`, `apps/gateway/`.
- **Ghi chú PR đang giữ:**
  - `apps/mobile/src/profile/ProfileScreen.tsx` (giữ bởi **#616**): KHÔNG sửa.
  - `apps/mobile/App.tsx` (giữ bởi **#618** và **#561**): chỉ thêm 2 dòng nhỏ bắt buộc cho mục #26 (`recordRoute(currentRoutePath)` và đổi `onReport={() => openRoute('/gop-y')}` thành `'/gop-y?loai=loi'`).
  - `apps/mobile/package-lock.json` (giữ bởi **#595**): KHÔNG thêm thư viện npm mới.
  - `apps/mobile/ios/BeCuTit/CuTitChibiAvatar.*` / `project.pbxproj` (giữ bởi **#559**): KHÔNG sửa.
  - `apps/mobile/src/auth/ownerDeletionCleanup.ts` (giữ bởi **#547**), `LessonScreen.tsx`/`buildExercise.ts` (giữ bởi **#565**): KHÔNG sửa.
  - Đã bỏ qua hướng dẫn chiếu sáng, kiểm tra cập nhật app, #615, #611.
- **Chưa kiểm:** chưa chạy máy ảo Android/iOS (theo yêu cầu tránh chạy song song); chưa kiểm thật với Gateway/dịch vụ ngoài.

## Bảng đối chiếu 38 mục trong `hoso.md`

| STT | Mục | Trạng thái | Kiểm bằng gì | Lý do nếu chưa / ghi chú |
| ---: | --- | --- | --- | --- |
| 1 | Tải ảnh đại diện từ máy (`avatarPick`) | **Đã sửa (trong `AvatarPage.tsx`)** | `tsc`, `jest`, `bundle` | Đặt nút `avatar-pick-photo` ở `AvatarPage.tsx` (dùng `NativeModules.CuTitMediaPicker.pickImage(256)` + kiểm `AVATAR_MAX_BYTES`), vì `ProfileScreen.tsx` đang bị PR #616 giữ. Ghi chú: module native trên Android/iOS hiện giới hạn cạnh tối thiểu `320px`, nếu ảnh > 40 KB sẽ báo `avatarFail` và dọn tệp tạm. |
| 2 | Gỡ ảnh đại diện ngay trong Hồ sơ | **Chưa sửa** | — | `apps/mobile/src/profile/ProfileScreen.tsx` đang bị PR #616 giữ; nút `avatarRemove` hiện vẫn dùng được trong `AvatarPage.tsx`. |
| 3 | Báo đã lưu ảnh / đã lưu tên khi quay về Hồ sơ | **Chưa sửa** | — | Cần hiện banner trên `apps/mobile/src/profile/ProfileScreen.tsx`, nhưng tệp đang bị PR #616 giữ. |
| 4 | Khóa nút Lưu & báo ngoại tuyến trong Xưởng chibi | **Đã sửa** | `tsc`, `jest`, `bundle` | `AvatarPage.tsx` dùng `useOnlineStatus()`, hiện `offline` và khóa Lưu / Chọn ảnh / Xóa ảnh khi mất mạng. |
| 5 | Phân biệt lỗi 400 (tên không hợp lệ) khi lưu tên | **Đã sửa** | `hosoParityUi.test.tsx` | `DisplayNameScreen.tsx` kiểm `status === 400 ? 'bad' : 'saveFailed'`. |
| 6 | Tự tải lại / hủy bản nháp nếu đổi tài khoản khi đang sửa tên | **Đã sửa** | `hosoParityUi.test.tsx` | `DisplayNameScreen.tsx` đăng ký `session.onUserChange`, xóa bản nháp và tăng `revision`. |
| 7 | Cách tính `streak` có tính giây học | **Sai (không sửa)** | `drillParity.test.tsx` | Kiểm `packages/state/src/gamification.ts:50-58`: hàm `learnedDays(_activity, xpByDay, frozenDays)` **cố ý bỏ qua `_activity`** theo quyết định chủ dự án ngày 21/12/2026 (chỉ tính ngày có XP > 0 hoặc đóng băng; test `drillParity.test.tsx:217` cũng khóa hành vi này). |
| 8 | Đổi giao diện Sáng / Tối / Theo hệ thống | **Chưa sửa** | — | Quy tắc chủ dự án #2 (`QUY-TAC-CHU-DU-AN.md`) và yêu cầu việc: **chỉ làm theme sáng**. |
| 9 | Nạp danh sách giọng đọc động từ `/v1/speech/voices` | **Đã sửa** | `tsc`, `jest`, `bundle` | `StudySettingsSubScreen` (`SettingsSubScreen.tsx`) gọi `GET /v1/speech/voices` theo `VoiceListResponseSchema`, lỗi/rỗng thì dùng `speechVoices` dự phòng. |
| 10 | Báo lỗi khi bấm "Nghe thử giọng" thất bại | **Đã sửa** | `tsc`, `jest`, `bundle` | `StudySettingsSubScreen` truyền `onUnavailable` và bắt mã lỗi `no-vietnamese-voice` / lỗi khác (bỏ qua `interrupted`), hiện `noViVoice` / `voiceFailed` (`accessibilityRole="alert"`). |
| 11 | Dòng `<SyncLine />` ở Cài đặt Học & Ngôn ngữ | **Đã sửa** | `tsc`, `jest`, `bundle` | Tách `apps/mobile/src/more/SyncLine.tsx`, gắn vào `StudySettingsSubScreen` và `LanguagePage`. |
| 12 | Cờ ẩn/hiện đoạn giải thích chấm phát âm Chăm chỉ | **Đã sửa** | `tsc`, `jest`, `bundle` | `PrivacySettingsPage` (`SettingsPages.tsx`) kiểm `resolveFriendActivityFlags().diligenceEnabled` (mặc định `false` như web khi chưa bật cờ). |
| 13 | Giữ hiển thị `liveConsent`/`liveVideoConsent` sau khi rút lại và mở lại trang | **Đã sửa** | `hosoParity.test.ts` | Lưu bền `liveConsentAsked` / `liveVideoConsentAsked` trong `deviceSettings.ts` và đọc lại ở `PrivacySettingsPage`. |
| 14 | Tự khóa công tắc giảm chuyển động theo hệ điều hành | **Chưa sửa (giữ tốt hơn web)** | — | `MotionPage` đọc `AccessibilityInfo.isReduceMotionEnabled()` và khóa công tắc khi hệ điều hành bật — hành vi trợ năng đúng hơn trên di động, không hạ cấp cho giống web. |
| 15 | Ghi nhớ "Để sau" & nút thu gọn "Tùy chọn" cho thẻ Push chat | **Đã sửa** | `hosoParityUi.test.tsx` | `PushPromptCard.tsx` lưu `becutit.pushPrompt.later` vào `AsyncStorage`, khi thu gọn hiện dòng tiêu đề + nút "Tùy chọn"/"Options". |
| 16 | Banner giải thích phiên bị chặn (`merged_elsewhere` / `signed_out`) ở `/dang-nhap` | **Đã sửa** | `loginKeyboard.test.tsx`, `tsc`, `jest` | `LoginScreen.tsx` đọc `session.blockedReason?.()` và nghe `session.onUserChange?.(...)`, hiện `noticeMergedElsewhere` / `noticeSignedOut`. |
| 17 | Đăng nhập Google trên iOS | **Chưa sửa** | — | Cần OAuth client ID Google iOS, tài khoản/khóa mới và sửa `project.pbxproj` (đang bị PR #559 giữ). |
| 18 | Xử lý `account_locked` kèm lối mở `/tai-khoan-bi-khoa` ở `AccountSecurity` | **Đã sửa** | `hosoParityUi.test.tsx` | `AccountSecurity.tsx` bắt `err.code === 'account_locked'`, hiện `errLocked` và nút mở `/tai-khoan-bi-khoa` (truyền `open` từ `AccountPage`). |
| 19 | Cờ `fresh` khi tạo mới mã dự phòng | **Đã sửa** | `tsc`, `jest`, `bundle` | `AccountSecurity.tsx` truyền `fresh` cho `<BackupCode code={backup} fresh ... />`. |
| 20 | Thước độ mạnh mật khẩu & gợi ý khi đổi mật khẩu | **Đã sửa** | `tsc`, `jest`, `bundle` | Xuất `PasswordStrength` từ `ForgotPasswordForm.tsx`, gắn `hint={t('passwordHint')}` và `<PasswordStrength />` trong `AccountSecurity.tsx`. |
| 21 | Nhãn nút gửi mã xác minh khi gắn email | **Đã sửa** | `tsc`, `jest`, `bundle` | `AccountSecurity.tsx` đổi `t('sendCode')` sang `t('emailSend')`. |
| 22 | Thông báo `recoverOk` sau khi khôi phục tài khoản khách | **Đã sửa** | `tsc`, `jest`, `bundle` | `AccountPage` (`SettingsPages.tsx`) hiện `tl('recoverOk', { n })` sau khi `pullAndReplace(() => session.recover(...))`. |
| 23 | Thông báo `dataDone` / `dataNone` khi tải dữ liệu | **Đã sửa** | `tsc`, `jest`, `bundle` | `AccountPage`, `LockedAccountPage` và `PrivacySettingsPage` (`SettingsPages.tsx`) kiểm kết quả `downloadAccountData()` và hiện `td('dataDone')` / `td('dataNone')`. |
| 24 | Xóa tài khoản: khách không phải gõ `XOA`/`DELETE` | **Đã sửa (phần khách)** | `tsc`, `jest`, `bundle` | `DeleteAccountRoute.tsx` thêm bước xác nhận 1 nút `tl('resetYes')` cho khách (không đòi gõ chữ). Vẫn giữ màn riêng `/xoa-tai-khoan` thay vì nhúng nội tuyến trong `AccountPage`/`LockedAccountPage` để phù hợp bố cục mobile. |
| 25 | Gửi góp ý trên iOS | **Đã sửa** | `hosoParityUi.test.tsx` | Bỏ khóa `Platform.OS === 'android'` trong `FeedbackPages.tsx` (iOS đã có `versionCode`/`versionName` ở `CuTitPlayback.m` và `pickImage` ở `CuTitMediaPicker.m`; phần chọn video iOS vẫn tự ẩn theo `canPickFeedbackVideo`). |
| 26 | Đọc `?loai=loi`, đính kèm lỗi `ScreenErrorBoundary` và `recentRoutes` | **Đã sửa** | `hosoParity.test.ts`, `hosoParityUi.test.tsx` | Thêm `src/shell/routeTrail.ts`, gọi `captureScreenError` trong `ScreenErrorBoundary.tsx`, đọc `?loai=loi` + `error` + `recentRoutes` trong `FeedbackPages.tsx`; thêm 2 dòng nhỏ trong `App.tsx` (`recordRoute(currentRoutePath)` và `'/gop-y?loai=loi'`). |
| 27 | Đổi nhãn nút thành "Gửi lại" (`fbRetry`) sau khi gửi lỗi | **Đã sửa** | `hosoParityUi.test.tsx` | `FeedbackPages.tsx` thêm trạng thái `'error'` và hiện `t('fbRetry')`. |
| 28 | Mở đúng mục `?muc=<id>` ở "Góp ý của tôi" và tự đánh dấu đã đọc | **Đã sửa** | `hosoParityUi.test.tsx` | `MyFeedbackPage` đọc `route`, đưa mục khớp lên đầu, mở sẵn và gọi `markFeedbackRead`. |
| 29 | Xem trước dòng đầu, số tệp/`fbFilesPurged`, tiêu đề dòng thời gian, `fbNoReply`, `fbOwner:`, `fbStatus.done` | **Đã sửa** | `hosoParityUi.test.tsx` | `MyFeedbackPage` (`FeedbackPages.tsx`) khớp `MyFeedback.tsx` bên web và bỏ chuỗi ép cứng `'Đã xử lý'`. |
| 30 | Tắt chấm đỏ góp ý chưa đọc ở tab Hồ sơ sau khi mở đọc | **Đã sửa** | `hosoParityUi.test.tsx` | `MyFeedbackPage` gọi `refreshProfileBadge()` sau `markFeedbackRead` (cả khi mở tay lẫn `?muc=<id>`). |
| 31 | Hướng dẫn: `topicLesson` → `/bai-hoc/u0al1`, xếp `topicInvite` trước `topicFind`, gập từng chủ đề | **Đã sửa** | `hosoParityUi.test.tsx` | Cập nhật `GUIDE_GROUPS` và thêm trạng thái gập/mở riêng cho từng chủ đề (mặc định đóng, mở khi tìm kiếm) trong `HelpPages.tsx`. |
| 32 | Nút Quay lại trên `/dieu-khoan` và `/xoa-tai-khoan?muc=huong-dan` | **Đã sửa** | `hosoParityUi.test.tsx` | Bỏ `hideBack: true` và truyền `backLabel` cho `TermsPage` và `DeleteAccountPage` trong `HelpPages.tsx`. |
| 33 | `/tinh-trang` không đổ lỗi cho máy chủ khi máy đang mất mạng | **Đã sửa** | `hosoParityUi.test.tsx` | `StatusPage` (`HelpPages.tsx`) kiểm `isOnlineNow()` trước khi gọi `checkStatus`, hiện `t('offline')` và trạng thái `unknown`. |
| 34 | Xếp lớp: thử lại câu hỏi không gửi lại câu trả lời cũ | **Đã sửa** | `hosoParityUi.test.tsx` | `OnboardingPage.tsx` gọi `runQuiz(undefined)` khi bấm Thử lại (chỉ hiện nút Thử lại khi đã có câu hỏi `question`). |
| 35 | Xếp lớp: hiện `hint` dưới mỗi thẻ mục tiêu & tiêu đề lỗi `quizOffline` | **Đã sửa** | `hosoParityUi.test.tsx` | `OnboardingPage.tsx` + `WebControls.tsx` hiển thị `hint` dưới thẻ mục tiêu và hiện tiêu đề `t('quizOffline')` khi lỗi mạng/timeout. |
| 36 | Thông báo: định dạng ngày theo ngôn ngữ | **Đã sửa** | `tsc`, `jest`, `bundle` | `NotificationsScreen.tsx` dùng `Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', { day: '2-digit', month: '2-digit' })` (fallback `dd/mm` hoặc `mm/dd`). |
| 37 | Phát hiện mất mạng tức thời ở Shell & màn Thông báo | **Đã sửa một phần** | `hosoParity.test.ts`, `tsc`, `jest` | Thêm `src/shell/networkStatus.ts`, cập nhật tức thời từ `ServiceNotice.tsx` và lỗi đồng bộ; `inbox.ts` và `useInbox.ts` phân biệt lỗi `offline`/`timeout` sang `status: 'offline'`. **Chưa cài `NetInfo`** để nghe sự kiện mạng gốc từ OS vì `apps/mobile/package-lock.json` đang bị PR #595 giữ. |
| 38 | Báo cáo lỗi kỹ thuật (Sentry) | **Chưa sửa** | — | Cần dịch vụ/tài khoản/DSN Sentry mới và thư viện native SDK (ngoài phạm vi). |

## Tóm tắt số lượng
- **Đã sửa:** 30 mục (#1*, #4, #5, #6, #9, #10, #11, #12, #13, #15, #16, #18, #19, #20, #21, #22, #23, #24*, #25, #26, #27, #28, #29, #30, #31, #32, #33, #34, #35, #36 — trong đó #1 và #24 ghi rõ giới hạn do PR #616 / bố cục mobile).
- **Đã sửa một phần:** 1 mục (#37 — thiếu `NetInfo` vì `package-lock.json` do PR #595 giữ).
- **Sai (không cần sửa):** 1 mục (#7).
- **Chưa sửa (bị chặn/ngoài phạm vi/quy tắc dự án):** 6 mục (#2, #3 do PR #616; #8 chỉ theme sáng; #14 RN trợ năng tốt hơn web; #17 Google iOS; #38 Sentry).
- Tổng cộng: 30 + 1 + 1 + 6 = **38 mục**.
