# Rà soát `apps/mobile` so với web và mở rộng ảnh chụp smoke Android

- **Ngày:** 2026-12-26
- **Phiên / người thực hiện:** Antigravity (Gemini Helium High)
- **Tệp đã sửa / tạo:**
  - `apps/mobile/scripts/emulator-smoke.mjs` (thêm hàm bấm theo nhãn/cuộn/bắt lỗi từng màn và bổ sung các ảnh `20-` đến `44-` trong mục `Màn con`, giữ nguyên toàn bộ bước kiểm và ảnh `01-` đến `19-`)
  - `docs/nhat-ky/viec/2026-12-26-mobile-ra-soat-thieu.md` (tệp này)
- **Không chạm:** `apps/mobile/src/**`, `apps/mobile/App.tsx`, git commit/push/merge/deploy, thư viện.

## Bảng đối chiếu web (`apps/host-shell`, `apps/mfe-*`) với `apps/mobile`

| Đường dẫn / Tính năng web | Nguồn web | Tương ứng `apps/mobile` | Trạng thái | Ghi chú / Còn thiếu gì |
|---|---|---|---|---|
| `/` (Học) | `mfe-path` (`PathHome`, `GoalPanel`, `Motivation`) | `HomeScreen.tsx` | Có nhưng thiếu | `GoalRing` cố định `ratio={0}`; thiếu `GoalPanel`, `EarnedMoment`/ăn mừng, nhắc học. |
| `/bai-hoc/:lessonId` | `mfe-path` (`LessonScreen`, `SessionRunner`) | `LessonScreen.tsx`, `SessionRunner.tsx` | Có nhưng thiếu | Chưa đồng bộ server; chưa có `startDiligence`, `startVerifiedXp`, `EarnedMoment`. |
| `/kiem-tra/:unitId` | `mfe-path` (`TestOutScreen`) | `TestOutScreen.tsx` | Đã có | Chạy cục bộ; chưa đồng bộ server. |
| `/on-tap` | `mfe-path` (`ReviewScreen`) | `ReviewScreen.tsx` | Đã có | Thẻ SM-2 cục bộ (AsyncStorage); chưa đồng bộ server. |
| `/on-tap/nhiem-vu` | `mfe-path` (`DailyQuestReviewRoute`, sau cờ `VITE_DAILY_QUEST_PREVIEW`) | `DailyQuestReview.tsx` | Đã có | Đã gắn sẵn route; chưa có bảng `DailyQuestPanel` ngoài Hồ sơ. |
| `/luyen-tap-chung` | `host-shell` (`PracticeHub`) | `PracticeScreen.tsx` | Đã có | Hero Ôn tập + 7 thẻ luyện/tra cứu. |
| `/luyen-tap` | `mfe-practice` (`DrillScreen`) | `DrillSubScreen.tsx` | Đã có | Có ghi lượt làm và phát mẫu. |
| `/ghep-cau` | `mfe-practice` (`SentenceBuilderScreen`) | `SentenceSubScreen.tsx` | Đã có | Dùng `checkSentenceOrder` (A8) từ `@vietlearning/contracts/a8`. |
| `/phat-am` | `mfe-speech-lab` (`ToneLabScreen`) | `ToneLabSubScreen.tsx` | Đã có | Dùng `ContourChart`, `usePcmRecorder`, `analyzeRecording`. |
| `/phong-thanh` | `mfe-speech-lab` (`ToneGymScreen`) | `ToneGymSubScreen.tsx` | Đã có | — |
| `/phuong-ngu` | `mfe-speech-lab` (`DialectScreen`) | `DialectSubScreen.tsx` | Đã có | — |
| `/xung-ho` | `mfe-knowledge` (`HonorificMatrixScreen`) | `HonorificSubScreen.tsx` | Đã có | — |
| `/van-hoa` | `mfe-knowledge` (`CultureGuideScreen`) | `CultureSubScreen.tsx` | Đã có | — |
| `/hoi-thoai` | `mfe-conversation` (`ChatScreen`) | `ChatScreen.tsx` | Có nhưng thiếu | `App.tsx` chưa truyền `capturePhoto` và `onPhotoStudy` nên nút chụp/gửi ảnh và "Học từ trong ảnh" chưa hoạt động; chưa có hộp `AiConsentDialog` đầy đủ như web. |
| Camera từ vựng (dialog trong `/hoi-thoai`) | `mfe-vision` (`CameraScreen` / `CameraStudyTool`) | — | Chưa có | Chưa có màn/modal học từ qua camera. |
| `/nhap-vai` | `mfe-conversation` (`RoleplayScreen`) | `RoleplaySubScreen.tsx` | Đã có | Danh sách từ `scenarios.json`, phiên SSE, giọng nói, tổng kết thẻ ôn. |
| `/goi-thoai` | `mfe-conversation` (`CallScreen`, `live/LiveCall`) | `TutorCallScreen.tsx` | Có nhưng thiếu | Chỉ có gọi theo lượt (ghi âm → STT → LLM → đọc TTS); chưa có gọi trực tiếp (`LiveCall`) và chưa gửi khung hình camera khi gọi video. |
| `/ban-be` | `mfe-learner` (`FriendsScreen`, `FriendsPanel`, `FriendActivities`, `events/*`) | `FriendsScreen.tsx`, `FriendsPanel.tsx`, `QuestCard.tsx` | Có nhưng thiếu | Chưa có `FriendActivities` (`ChallengePanel`, `VocabularyQuiz`, `DiligencePanel`, `VerifiedXpPanel`, `PrivateEventsPanel`, `EventBoard`); chưa hiện ảnh đại diện thật của bạn (`FriendAvatar`). |
| `/ban-be/tim` (và `/ban-be/tim/loi-moi`) | `mfe-social` (`FindFriend`) | `SocialRoutes.tsx` (`FindFriendPage`, `Gate`) | Đã có | Gồm cổng khách/tuổi/handle và lời mời đến. |
| `/moi`, `/moi/:code` | `mfe-social` (`Invite`) | `SocialRoutes.tsx` (`InvitePage`) | Đã có | — |
| `/tin-nhan`, `/tin-nhan/moi`, `/tin-nhan/:id`, `/tin-nhan/ban-be/:id` | `mfe-social` (`chat/*`, `groups/*`, `media/*`) | `SocialChat.tsx`, `ChatAttachment.tsx` | Có nhưng thiếu | Chưa có gửi ảnh (`prepareImage`), gửi tin nhắn thoại (`HoldToTalk`/`voiceRecorder`), hiển thị `ReadBy`. |
| `/goi/:callId`, `/goi/moi` | `mfe-social` (`call/*`) | `CallScreen.tsx`, `useIncomingCall.ts` | Có nhưng thiếu | Có WebRTC và nhận cuộc gọi trong app; chưa có thông báo đẩy cuộc gọi nền (FCM), chưa có `ringtone`. |
| `/ho-so` | `mfe-learner` (`ProfileScreen`, `ProfileInsights`, `DailyQuestPanel`) | `ProfileScreen.tsx`, `ProfileInsights.tsx` | Có nhưng thiếu | Thiếu `DailyQuestPanel`, chấm đỏ góp ý chưa đọc (`FeedbackDot`). |
| `/ho-so/ten-hien-thi` | `mfe-learner` (`DisplayNameScreen`) | `DisplayNameScreen.tsx` | Đã có | — |
| `/ho-so/nhan-vat` | `mfe-learner` (`AvatarEditor`, `ChibiAvatarBuilder`) | `AvatarPage.tsx` | Có nhưng thiếu | Chỉ chọn 4 ảnh dựng sẵn (`avatarPresets.json`); thiếu trình phối nhân vật nhiều lớp (`ChibiAvatarBuilder`). |
| `/tien-do` | `mfe-learner` (`ProgressScreen`) | `ProgressSubScreen.tsx` | Đã có | Tính cục bộ; chưa đồng bộ server. |
| `/bat-dau` | `mfe-learner` (`OnboardingScreen`) | `OnboardingPage.tsx` | Đã có | Đủ 5 bước + xếp lớp `/v1/placement/next` hoặc tự chọn trình độ. |
| `/dang-nhap` | `mfe-learner` (`AuthScreen`, `ForgotPassword`, `MergeDialog`) | `LoginScreen.tsx`, `ForgotPasswordForm.tsx` | Có nhưng thiếu | Chưa có đăng nhập Google, chưa có `MergeDialog` gộp tiến độ khách. |
| `/cai-dat` | `mfe-learner` (`SettingsIndex`, `UpdateCheckRow`) | `SettingsSubScreen.tsx` | Đã có | Đủ 8 dòng + kiểm tra cập nhật `/v1/app/version`. |
| `/cai-dat/giao-dien` | `mfe-learner` (`GiaoDien.tsx`) | `AppearancePage` (`SettingsPages.tsx`) | Có nhưng thiếu | Chỉ hiển thị tĩnh "Sáng" (khớp quyết định chỉ theme sáng, khác UI chọn Sáng/Tối/Theo máy trên web). |
| `/cai-dat/ngon-ngu` | `mfe-learner` (`NgonNgu.tsx`) | `LanguagePage` (`SettingsPages.tsx`) | Có nhưng thiếu | Chỉ hiển thị tĩnh "Tiếng Việt"; chưa có chuyển ngôn ngữ `en`/`vi`. |
| `/cai-dat/hoc` | `mfe-learner` (`Hoc.tsx`) | `StudySettingsSubScreen` (`SettingsSubScreen.tsx`) | Đã có | Phương ngữ, giọng, tốc độ, nghe thử, gia sư, mức sửa lỗi, bài nghe/nói. |
| `/cai-dat/am-thanh` | `mfe-learner` (`AmThanh.tsx`) | `SoundPage` (`SettingsPages.tsx`) | Có nhưng thiếu | Chỉ có công tắc Rung; thiếu âm hiệu ứng (`sfx`), nhạc nền (`music`), chọn bản nhạc và âm lượng. |
| `/cai-dat/chuyen-dong` | `mfe-learner` (`ChuyenDong.tsx`) | `MotionPage` (`SettingsPages.tsx`) | Đã có | — |
| `/cai-dat/quyen-rieng-tu` | `mfe-learner` (`QuyenRiengTu.tsx`) | `PrivacySettingsPage` (`SettingsPages.tsx`) | Có nhưng thiếu | Chỉ rút đồng ý giọng nói; thiếu rút đồng ý camera, gọi trực tiếp (thoại/hình), thông báo đẩy; nút tải dữ liệu đặt ở `/cai-dat/tai-khoan`. |
| `/cai-dat/tai-khoan` | `mfe-learner` (`TaiKhoan.tsx`, `AccountGroup.tsx`, `DownloadData.tsx`) | `AccountPage` + `AccountSecurity.tsx` | Có nhưng thiếu | Chưa có thao tác gọi API xóa tài khoản (`DELETE /v1/me`) — nút "Xóa tài khoản và dữ liệu" chỉ mở trang hướng dẫn `/xoa-tai-khoan`; chưa có liên kết Google. |
| `/tro-giup` | `host-shell` (`HelpRoute`) | `HelpSubScreen.tsx` | Đã có | Đủ 5 dòng điều hướng. |
| `/huong-dan` | `host-shell` (`LearnerGuideRoute`) | `GuidePage` (`HelpPages.tsx`) | Đã có | Chỉ tiếng Việt. |
| `/gop-y`, `/gop-y/cua-toi` | `mfe-learner` (`FeedbackScreen`, `MyFeedback`) | `FeedbackPage`, `MyFeedbackPage` (`FeedbackPages.tsx`) | Có nhưng thiếu | Thiếu đính kèm ảnh/video (`prepareImage`, `videoDuration`), lưu nháp (`feedbackDraft`), chấm đỏ chưa đọc (`useFeedbackUnread`); nút gửi chỉ bật trên Android. |
| `/tinh-trang` | `host-shell` (`StatusPage`) | `StatusPage` (`HelpPages.tsx`) | Đã có | — |
| `/dieu-khoan` | `host-shell` (`TermsPage`) | `TermsPage` (`HelpPages.tsx`) | Đã có | Chỉ tiếng Việt. |
| `/quyen-rieng-tu` | `host-shell` (`PrivacyRoute`) | `PrivacyPage` (`HelpPages.tsx`) | Đã có | Chỉ tiếng Việt. |
| `/xoa-tai-khoan` | `host-shell` (`DeleteAccountInfoRoute`) | `DeleteAccountPage` (`HelpPages.tsx`) | Đã có | Chỉ tiếng Việt (trang thông tin tĩnh). |
| `/tai-khoan-bi-khoa` | `host-shell` (`PagesRoute`, `LockedAccount`) | `LockedAccountPage` (`SettingsPages.tsx`) | Đã có | Đã nối `onAccountLocked` trong `App.tsx`. |
| Đường cũ (`/tuy-chinh`, `/kham-pha`, `/camera`) | `host-shell` (`LegacyRedirects`) | `LEGACY_ROUTES` (`App.tsx`) | Đã có | Chuyển hướng tương đương web. |
| Tính năng nền Host (sync, push, Sentry, cập nhật tự động, offline/error boundary, i18n) | `host-shell` (`account/`, `native/`, `monitoring/`, `update/`, `notice/`) | — | Chưa có | Chưa có `/v1/sync`, FCM push, Sentry, hộp/ép cập nhật tự động (`UpdateLayer`/`ForcedUpdate`), dải mất mạng toàn app, `NoticeBanner`, `ScreenErrorBoundary`, đa ngôn ngữ `vi`/`en`. |

## Ảnh mới bổ sung vào `apps/mobile/scripts/emulator-smoke.mjs`

- `20-cai-dat-giao-dien` → `/cai-dat/giao-dien`
- `21-cai-dat-ngon-ngu` → `/cai-dat/ngon-ngu`
- `22-cai-dat-hoc` → `/cai-dat/hoc`
- `23-cai-dat-am-thanh` → `/cai-dat/am-thanh`
- `24-cai-dat-chuyen-dong` → `/cai-dat/chuyen-dong`
- `25-cai-dat-quyen-rieng-tu` → `/cai-dat/quyen-rieng-tu`
- `26-cai-dat-tai-khoan` → `/cai-dat/tai-khoan` (bỏ qua nếu hiện mã khôi phục)
- `27-quyen-rieng-tu` → `/quyen-rieng-tu`
- `28-xoa-tai-khoan` → `/xoa-tai-khoan`
- `29-tro-giup` → `/tro-giup`
- `30-huong-dan` → `/huong-dan`
- `31-gop-y` → `/gop-y`
- `32-gop-y-cua-toi` → `/gop-y/cua-toi`
- `33-tinh-trang` → `/tinh-trang`
- `34-dieu-khoan` → `/dieu-khoan`
- `35-bat-dau` → `/bat-dau`
- `36-nhan-vat` → `/ho-so/nhan-vat`
- `37-ten-hien-thi` → `/ho-so/ten-hien-thi`
- `38-tien-do` → `/tien-do`
- `39-vuot-cap` → `/kiem-tra/u0a`
- `40-tim-ban` → `/ban-be/tim`
- `41-ma-moi` → `/moi`
- `42-nhap-vai` → `/nhap-vai`
- `43-nhap-vai-phien` → `/nhap-vai` (bên trong kịch bản `sc1`)
- `44-goi-cu-tit` → `/goi-thoai?video=0`

## Đã kiểm / chưa kiểm

- **Đã kiểm:**
  - Đối chiếu trực tiếp mã nguồn `apps/host-shell/src/routes.tsx`, `apps/host-shell/src/App.tsx`, `apps/host-shell/src/shell/navMap.ts`, `apps/mfe-*`, `apps/mobile/App.tsx`, `apps/mobile/src/**`.
  - Kiểm cú pháp `node --check apps/mobile/scripts/emulator-smoke.mjs`.
  - Đối chiếu từng `testID` và nhãn dùng trong `emulator-smoke.mjs` có mặt trong `apps/mobile/src`.
- **Chưa kiểm:**
  - Chưa chạy `emulator-smoke.mjs` trên giả lập Android 35 (script chỉ chạy trên runner Linux GitHub Actions với AVD API 35).
