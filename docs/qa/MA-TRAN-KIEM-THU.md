# Ma trận kiểm thử Bé Cu Tít

Mỗi dòng nhận diện một route, một trang tĩnh hoặc một mục quản trị. Cột kiểm thử liệt kê các tệp tiêu biểu. **THIẾU** đánh dấu hành vi chưa có bằng chứng tự động trong phạm vi rà soát, kể cả khi cùng route đã có kiểm thử khác. **Giả lập** nghĩa là trình duyệt đi qua giao diện thật với phản hồi API được dựng trong spec. **Khói** xác nhận một lần mở màn hoặc phản hồi chính. CI vẫn giữ các ca kiểm thử chuyên sâu.

- **Host** · Unit nằm trong `apps/host-shell/src` và `apps/mfe-*/src`; e2e trong `apps/host-shell/e2e`. Job `mobile-e2e` chạy Chrome giả lập hai cỡ điện thoại với Gateway PGlite và dữ liệu mẫu cho AI. Các tính năng thiết bị thật, trình duyệt Safari thật và AI có khóa cần bằng chứng riêng.
- **Admin** · Unit nằm trong `apps/admin/src`; e2e trong `apps/admin/e2e`. Job `web-e2e (admin)` dùng lẫn Gateway PGlite và fixture API, theo từng dòng.
- **Landing** · Unit nằm trong `apps/landing/test`; e2e trong `apps/landing/e2e`. Job `web-e2e (landing)` kiểm bản dựng với receipt thử và kiểm liên kết nội bộ.
- **Gateway** · Các tệp `*.test.mjs` dưới đây nằm trong `apps/gateway/test`. Job `core` chạy kiểm thử Gateway, thường dùng PGlite hoặc fixture. Job `gateway-postgres` chạy cùng suite với Postgres tạm cho các bài dùng `testDbProvider()`. Dòng có `data-isolation.test.mjs` mô tả bằng chứng về quyền truy cập hoặc phản hồi, có thể chỉ kiểm một nhánh. WebSocket được kiểm qua kết nối thật ở các bài `ws-*.test.mjs`.

## App học

| Phần | Route | Tính năng | Unit / e2e và phạm vi |
| --- | --- | --- | --- |
| Host | `/` | Lộ trình, màn chào, tiếp tục bài | `PathHome.test.tsx`, `Home.test.tsx`; `path.spec.ts`, `welcome.spec.ts`, `intro.spec.ts`, `home-checkpoint.spec.ts` |
| Host | `/xung-ho` | Chọn vai và tra bảng xưng hô | `knowledgeScreens.test.tsx`, `HonorificExplorerDrawer.test.tsx`; `app.spec.ts` |
| Host | `/van-hoa` | Cẩm nang, tìm thẻ và hỏi | `knowledgeScreens.test.tsx`; `app.spec.ts`, `luong-moi.spec.ts` |
| Host | `/hoi-thoai` | Chat Cu Tít, nhập giọng, công cụ ảnh | `ChatScreen.test.tsx`, `useChatSession.test.tsx`, `CameraScreen.consent.test.tsx`; `app.spec.ts`, `conversation.spec.ts`, `chat-the-bam.spec.ts`, `camera-layout.spec.ts` |
| Host | `/nhap-vai` | Tình huống, làm nhiệm vụ và tổng kết | `RoleplayScreen.test.tsx`; `app.spec.ts`, `tinh-huong.spec.ts` |
| Host | `/phat-am` | Thu âm, đồ thị cao độ, phản hồi | `feedback.test.tsx` (mfe-speech-lab); `app.spec.ts`, `speech-fallback.spec.ts` |
| Host | `/phuong-ngu` | Nghe, lọc và lưu từ ba vùng | `DialectScreen.test.tsx`; `app.spec.ts`, `sync.spec.ts` |
| Host | `/luyen-tap` | Phiên luyện 8 câu và tổng kết | `generateDrills.test.ts`; `app.spec.ts` |
| Host | `/ghep-cau` | Ghép câu, chấm và đưa vào ôn | `SentenceBuilderScreen.test.tsx`; `app.spec.ts`, `sentence-compact.spec.ts` |
| Host | `/ho-so` | Hồ sơ, số liệu và lối vào tài khoản | `ProfileScreen.test.tsx`; `profile-v3.spec.ts`, `luong-moi.spec.ts` |
| Host | `/ho-so/ten-hien-thi` | Sửa tên | `DisplayNameScreen.test.tsx`; `profile-display-name.spec.ts` |
| Host | `/ho-so/nhan-vat` | Chọn và lưu ảnh đại diện | `AvatarEditor.test.tsx`; `avatar.spec.ts` |
| Host | `/tro-giup` | Trợ giúp, mở hướng dẫn và pháp lý | `luong-moi.spec.ts`, `tai-khoan-dieu-khoan.spec.ts`, `gop-y.spec.ts` |
| Host | `/huong-dan` | Đọc hướng dẫn và phát lại tham quan | `LearnerGuideRoute.test.tsx`; `learner-guide.spec.ts` |
| Host | `/bat-dau` | Xếp lớp và chọn trình độ | `OnboardingScreen.test.tsx`; `app.spec.ts` (giả lập bài xếp lớp), `onboard-compact.spec.ts` |
| Host | `/bai-hoc/:lessonId` | Làm bài, chấm, lưu và tiếp tục | `SessionRunner.test.tsx`, `lessonSession.test.ts`; `path.spec.ts`, `intro.spec.ts`, `gd2.spec.ts`, `gd2b.spec.ts`, `lesson-scene.spec.ts` |
| Host | `/kiem-tra/:unitId` | Kiểm tra vượt unit | `TestOutScreen.test.tsx`, `emptyTestOut.test.tsx`; `path.spec.ts`, `gd4.spec.ts` |
| Host | `/goi-thoai` | Gọi thoại/video Cu Tít | `CallScreen.live.test.tsx`, `useCall.video.test.tsx`; `goi-truc-tiep.spec.ts`, `goi-video.spec.ts` |
| Host | `/on-tap` | Thẻ đến hạn, đổi lịch SM-2 | `ReviewScreen.test.tsx`, `ReviewUnscored.test.tsx`; `app.spec.ts` |
| Host | `/on-tap/nhiem-vu` | Nhiệm vụ ngày | `daily-quest.spec.ts`; trạng thái tắt trong CI thường, luồng bật trong `daily-quest-smoke.yml` |
| Host | `/luyen-tap-chung` | Lối vào các bài luyện và tra cứu | `dieu-huong.spec.ts`, `luong-moi.spec.ts`, `tab-loading.spec.ts` |
| Host | `/tien-do` | Thống kê, tuần học và huy hiệu | `ProgressScreen.test.tsx`; `app.spec.ts`, `gd4.spec.ts`, `progress-sync.spec.ts` |
| Host | `/ban-be` | Hồ sơ bạn bè, hẹn học, tiến độ đôi, hộp thư, sự kiện | `FriendsPanel.test.tsx`, `DiligencePanel.test.tsx`, `PrivateEventsPanel.test.tsx`; `friends.spec.ts`, `diligence.spec.ts`, `diligence-list.spec.ts`, `verified-xp.spec.ts`, `friend-challenges.spec.ts`, `ban-be-hop-thu.spec.ts`; kiểm sự kiện bật cờ trong `su-kien-thach-dau-smoke.yml` |
| Host | `/tin-nhan/*` | Hộp thư, phòng chat, liên kết DM, tạo nhóm | `SocialRoute.test.tsx`, `ConversationScreen.test.tsx`, `OpenDirectMessage.test.tsx`, `Groups.test.tsx`; `ban-be-chat.spec.ts`, `ban-be-nhom.spec.ts`, `ban-be-inbox.spec.ts`, `ban-be-hang-doi.spec.ts`; `khoi-route.spec.ts` (khói mới cho màn dự phòng `/tin-nhan/moi/*` khi chat bật) |
| Host | `/ban-be/tim` | Tìm theo tên và gửi lời mời | `Friends.test.tsx` (mfe-social); `ban-be-chat.spec.ts` |
| Host | `/moi/*` | Lời mời có mã hoặc nhập mã | `Friends.test.tsx` (mfe-social); `ban-be-chat.spec.ts`, `a11y.spec.ts` |
| Host | `/goi/:callId` | Chuẩn bị và gọi bạn bè | `FriendCallRoute.test.tsx`, `Call.test.tsx`; `ban-be-chuan-bi-goi.spec.ts`, `ban-be-goi.spec.ts`, `ban-be-goi-nguoi.spec.ts` |
| Host | `/dang-nhap` | Đăng nhập, đăng ký và giữ dữ liệu | `AuthScreen.test.tsx`; `auth.spec.ts`, `sync.spec.ts`; **THIẾU** e2e nhà cung cấp Google thật |
| Host | `/gop-y` | Gửi góp ý, ảnh/video, thông báo phản hồi | `FeedbackScreen.test.tsx`; `gop-y.spec.ts` |
| Host | `/gop-y/cua-toi` | Đọc trạng thái góp ý của mình | `MyFeedback.test.tsx`; `gop-y.spec.ts` |
| Host | `/cai-dat` | Danh mục tùy chọn | `settings.test.tsx`; `app.spec.ts`, `dieu-huong.spec.ts` |
| Host | `/cai-dat/:nhom` | Tùy chỉnh từng mục, tài khoản, dữ liệu, kiểm tra bản cập nhật | `AccountSection.test.tsx`, `UpdateCheckRow.test.tsx`; `app.spec.ts`, `sync.spec.ts`, `update.spec.ts`, `quyen-rieng-tu.spec.ts`, `tai-khoan-dieu-khoan.spec.ts` |
| Host | `/quyen-rieng-tu` | Chính sách vi/en | `PrivacyRoute.vi.test.tsx`, `PrivacyRoute.en.test.tsx`; `quyen-rieng-tu.spec.ts` |
| Host | `/xoa-tai-khoan` | Hướng dẫn xóa công khai vi/en | `DeleteAccountInfoRoute.test.tsx`; `dieu-huong.spec.ts` |
| Host | `/dieu-khoan` | Điều khoản | `AccountPages.test.tsx`; `tai-khoan-dieu-khoan.spec.ts` |
| Host | `/tinh-trang` | Tình trạng dịch vụ | `StatusPage.test.tsx`, `statusCheck.test.ts`; `tai-khoan-dieu-khoan.spec.ts` |
| Host | `/tai-khoan-bi-khoa` | Thông báo khóa, kiểm tra lại, giữ tiến độ | `AccountPages.test.tsx`; `tai-khoan-dieu-khoan.spec.ts` (giả lập 403) |
| Host | `/phong-thanh` | Luyện nghe thanh điệu, kết quả theo thanh | `toneGymModel.test.ts`; `gd2.spec.ts` |
| Host | `/tuy-chinh` | Link cũ sang Cài đặt | `navMap.test.ts`; `dieu-huong.spec.ts` |
| Host | `/kham-pha` | Link cũ sang Luyện tập | `navMap.test.ts`; `dieu-huong.spec.ts` |
| Host | `/camera` | Link cũ sang Cu Tít | `khoi-route.spec.ts` (khói mới); `app.spec.ts` kiểm công cụ ảnh sau khi vào chat |
| Host | `*` | Đường ngoài danh mục hiện Lộ trình | `khoi-route.spec.ts` (khói mới) |

Các phần dùng chung có bài riêng. `a11y.spec.ts` và `safe-area.spec.ts` kiểm trợ năng và vùng an toàn. `csp.spec.ts` kiểm chính sách tài nguyên trên các màn chính. `update-sw.spec.ts` kiểm cập nhật PWA. `sync.spec.ts` và `progress-sync.spec.ts` kiểm đồng bộ giữa phiên. **THIẾU** bộ kiểm lỗi console trên *mọi* route và luồng push/cuộc gọi nền trên thiết bị thật trong bốn job bắt buộc.

## Quản trị

Các mục sau đăng nhập dùng trạng thái điều hướng trong `App.tsx` và chia sẻ URL `/`. Tên ở cột màn là ID trong menu.

| Phần | Màn | Tính năng | Unit / e2e và phạm vi |
| --- | --- | --- | --- |
| Admin | `/` | Đăng nhập, TOTP, đổi ngôn ngữ và hướng dẫn | `App.test.tsx`, `AdminGuide.test.tsx`; `admin.spec.ts` (thật), `access-layout.spec.ts`, `guide.spec.ts` |
| Admin | `queue` | Hàng chờ góp ý, xem ảnh, cập nhật trạng thái | `admin.spec.ts` (thật) |
| Admin | `audit` | Nhật ký tác vụ quản trị | `AuditPage.test.tsx`; `admin.spec.ts` (thật) |
| Admin | `chat` | Báo cáo chat, xem bằng chứng và xử lý | `ChatReportPage.test.tsx`; `admin.spec.ts` (thật) |
| Admin | `users` | Tìm, khóa/mở và quản lý tài khoản học | `UsersPage.test.tsx`; `admin.spec.ts` (thật) |
| Admin | `metrics` | Số liệu, kiểm tra sức khỏe, thống kê | `MetricsPage.test.tsx`, `StatsSection.test.tsx`; `khoi-route.spec.ts` (khói mới, thật) |
| Admin | `settings` | Bật/tắt, giới hạn, nhà cung cấp và phiên bản | `SettingsPage.test.tsx`, `rnAppVersion.test.tsx`; `admin.spec.ts` (mở màn thật); **THIẾU** e2e lưu thay đổi và tải lại |
| Admin | `jobs` | Việc nền và thử chạy lại | `JobsPage.test.tsx`; `khoi-route.spec.ts` (khói mới, thật); **THIẾU** e2e thử lại một việc lỗi qua UI |
| Admin | `staff` | Danh sách và quản lý nhân viên | `StaffPage.test.tsx`; `khoi-route.spec.ts` (khói mới, thật); **THIẾU** e2e tạo/đổi vai trò nhân viên qua UI |
| Admin | `broadcasts` | Soạn, xem trước, xác nhận và hủy thông báo | `BroadcastsPage.test.tsx`; `khoi-route.spec.ts` (khói mới, thật); **THIẾU** e2e gửi thông báo tới thiết bị thật |
| Admin | `content` | Kho nội dung, sửa, duyệt, tranh và xem thử | `ContentListPage.test.tsx`, `ItemEditor.test.tsx`, `ItemEditor.review.test.tsx`, `MediaPicker.test.tsx`; `content.spec.ts` (giả lập), `admin.spec.ts` (thật) |
| Admin | `units` | Xếp unit, bài và xem trước | `UnitLessonPage.test.tsx`, `LessonPreview.test.tsx`; `content.spec.ts` (giả lập), `admin.spec.ts` (xuất gói thật) |
| Admin | `audio` | Nghe, duyệt và tải lên | `AudioPage.test.tsx`, `AudioPanel.test.tsx`; `content.spec.ts` (giả lập); **THIẾU** e2e trình duyệt với Gateway thật cho mục này |
| Admin | `import` | Nhập file, AI, tải mẫu và lưu nháp | `ImportPage.test.tsx`, `ImportPage.busy.test.tsx`; `admin.spec.ts` (file thật), `content.spec.ts` (AI giả lập) |
| Admin | `release` | Duyệt, phát hành và quay bản | `PublishPage.test.tsx`; `admin.spec.ts` (phát hành thật), `content.spec.ts` (giả lập); **THIẾU** e2e quay bản qua UI |
| Admin | `events` | Xem, duyệt, phát hành sự kiện nhóm | `PrivateEventsPage.test.tsx`, `PrivateEventControls.test.tsx`; `su-kien-nhom.spec.ts` (giả lập trong `su-kien-thach-dau-smoke.yml`); **THIẾU** e2e trình duyệt với Gateway thật cho mục này |

## Trang giới thiệu

| Phần | Route | Tính năng | Unit / e2e và phạm vi |
| --- | --- | --- | --- |
| Landing | `/` | Trang tiếng Việt, âm thanh, FAQ, dẫn sang app | `lang.test.ts`, `messages.test.ts`, `app-origin.test.ts`; `landing.spec.ts`, `hero-compact.spec.ts` |
| Landing | `/en/` | Trang tiếng Anh, âm thanh, đổi ngôn ngữ | `lang.test.ts`, `messages.test.ts`; `landing.spec.ts`, `hero-compact.spec.ts` |
| Landing | `/tai-apk/` | Tải APK có receipt, trạng thái sắp có, dùng web trên iPhone/máy tính | `apk.test.ts`; `landing.spec.ts` (cả liên kết không dấu gạch cuối) |
| Landing | `/en/tai-apk/` | Hướng dẫn tải tiếng Anh | `apk.test.ts`, `messages.test.ts`; `landing.spec.ts` (trợ năng, bố cục, luồng dùng web) |

**THIẾU** kiểm cài APK phát hành thật trên thiết bị trong suite Landing. Các tệp APK thử chỉ kiểm nội dung và địa chỉ liên kết của trang.

## Gateway

Dòng bên dưới dùng phương thức và URL đầy đủ. Các route `HEAD` tự sinh từ `GET` và `OPTIONS` tự sinh bởi CORS thuộc bài kiểm hạ tầng. Với đường có nhiều nhánh trạng thái hay quyền, tệp được nêu là điểm bắt đầu để tra cứu. Các bài provider thường dùng fixture hoặc cấu hình không có khóa.

| Phần | Route | Kiểm thử Gateway và phạm vi |
| --- | --- | --- |
| Gateway | `GET /healthz` | `health-db.test.mjs` |
| Gateway | `GET /healthz/db` | `health-db.test.mjs` |
| Gateway | `GET /v1/push/preferences` | `broadcasts.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/push/announcements` | `broadcasts.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/push/announcements/:consentId` | `broadcasts.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/app/version` | `app-version.test.mjs`, `admin-app-versions-rn.test.mjs` |
| Gateway | `GET /audio/:file` | `tts.test.mjs`, `content-public-assets-cache.test.mjs` |
| Gateway | `GET /audio/packs/:file` | `tts.test.mjs`, `content-public-assets-cache.test.mjs` |
| Gateway | `POST /v1/auth/guest` | `auth.test.mjs`, `auth-refresh-retry.test.mjs`, `session-revoke.test.mjs` |
| Gateway | `POST /v1/auth/refresh` | `auth.test.mjs`, `auth-refresh-retry.test.mjs`, `session-revoke.test.mjs` |
| Gateway | `POST /v1/auth/recover` | `auth.test.mjs`, `auth-refresh-retry.test.mjs`, `session-revoke.test.mjs` |
| Gateway | `POST /v1/auth/logout` | `auth.test.mjs`, `auth-refresh-retry.test.mjs`, `session-revoke.test.mjs` |
| Gateway | `POST /v1/me/password` | `auth-password.test.mjs`, `auth-otp.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/me/email/start` | `auth-password.test.mjs`, `auth-otp.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/me/email/verify` | `auth-password.test.mjs`, `auth-otp.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/me/backup-code` | `auth-password.test.mjs`, `auth-otp.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/auth/recovery-options` | `auth-recovery-options.test.mjs` |
| Gateway | `POST /v1/auth/register` | `auth-password.test.mjs` |
| Gateway | `POST /v1/auth/login` | `auth-password.test.mjs` |
| Gateway | `POST /v1/auth/password/forgot` | `auth-password.test.mjs`, `auth-otp.test.mjs` |
| Gateway | `POST /v1/auth/password/reset-email` | `auth-password.test.mjs`, `auth-otp.test.mjs` |
| Gateway | `POST /v1/auth/password/reset-backup` | `auth-password.test.mjs`, `auth-otp.test.mjs` |
| Gateway | `POST /v1/calls` | `calls.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/calls/:id/ice` | `calls.test.mjs`, `call-signaling.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/calls/:id/join` | `calls.test.mjs`, `call-signaling.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/calls/:id/decline` | `calls.test.mjs`, `call-signaling.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/calls/:id/leave` | `calls.test.mjs`, `call-signaling.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/calls/:id/stats` | `calls.test.mjs`, `call-signaling.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/turn` | `chat.test.mjs`, `gd3-chat.test.mjs`, `tutor-correction.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/summarize` | `chat-image-summary.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/attachments` | `chat-attachments.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/attachments/:id/url` | `chat-attachments.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/blob` | `chat-attachments.test.mjs` |
| Gateway | `GET /v1/chat/groups/:id/members` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/groups/:id/members` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/chat/groups/:id/members/:userId` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/groups/:id/members/:userId/role` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/groups/:id/leave` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/groups/:id/title` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/chat/groups/:id` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/groups/:id/readers` | `chat-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/reports` | `chat-reports.test.mjs`, `admin-chat.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/warnings` | `chat-reports.test.mjs`, `admin-chat.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/conversations` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/conversations/unread` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/conversations` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/conversations/:id` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/conversations/:id/messages` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/conversations/:id/messages` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/conversations/:id/read` | `chat-core.test.mjs`, `chat-order.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/conversations/:id/hide` | `chat-core.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/conversations/:id/unhide` | `chat-core.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/conversations/:id/mute` | `chat-core.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/messages/:id/recall` | `chat-recall.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/messages/:id/restore` | `chat-recall.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/vision/label` | `vision.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/pitch/reference/:id` | `practice-drills.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/culture/ask` | `llm.test.mjs`, `ai-no-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/content/manifest` | `content-publish.test.mjs`, `content-pack-cache.test.mjs` |
| Gateway | `GET /v1/content/packs/:file` | `content-publish.test.mjs`, `content-pack-cache.test.mjs` |
| Gateway | `GET /v1/diligence` | `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/pair` | `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/choice` | `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/start` | `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/finish` | `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/feedback` | `feedback.test.mjs`, `admin-feedback.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/feedback/mine` | `feedback.test.mjs`, `admin-feedback.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/feedback/mine/unread-count` | `feedback.test.mjs`, `admin-feedback.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/feedback/:id/read` | `feedback.test.mjs`, `admin-feedback.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/friend-challenges` | `friend-challenges.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friend-challenges/:friendshipId` | `friend-challenges.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/friends` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/friends/profile` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/invite` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/accept` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/friends/:id/goal` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/friends/:id` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/chat/settings` | `blocks.test.mjs`, `handle.test.mjs`, `chat-eligibility-real.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/settings` | `blocks.test.mjs`, `handle.test.mjs`, `chat-eligibility-real.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/handle` | `blocks.test.mjs`, `handle.test.mjs`, `chat-eligibility-real.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/requests` | `friend-requests.test.mjs`, `friends-concurrency.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/friends/requests` | `friend-requests.test.mjs`, `friends-concurrency.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/requests/:id/accept` | `friend-requests.test.mjs`, `friends-concurrency.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/requests/:id/decline` | `friend-requests.test.mjs`, `friends-concurrency.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/friends/:id/quest-active` | `friends.test.mjs`, `friend-requests.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/chat/blocks/:userId` | `blocks.test.mjs`, `handle.test.mjs`, `chat-eligibility-real.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/chat/blocks/:userId` | `blocks.test.mjs`, `handle.test.mjs`, `chat-eligibility-real.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/auth/nonce` | `auth-google.test.mjs` |
| Gateway | `POST /v1/auth/google` | `auth-google.test.mjs` |
| Gateway | `POST /v1/me/identities/google` | `auth-merge.test.mjs`, `auth-google.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/me/merge` | `auth-merge.test.mjs`, `auth-google.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/me/identities` | `auth-merge.test.mjs`, `auth-google.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/me/identities/:id` | `auth-merge.test.mjs`, `auth-google.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/live/status` | `live.test.mjs`, `live-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/live/session` | `live.test.mjs`, `live-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/live/session/:id/heartbeat` | `live.test.mjs`, `live-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/live/session/:id/end` | `live.test.mjs`, `live-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/live/words` | `live.test.mjs`, `live-provider.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/srs/due` | `learner.test.mjs`, `sync.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/analytics/summary` | `learner.test.mjs`, `sync.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/preferences` | `learner.test.mjs`, `sync.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/preferences` | `learner.test.mjs`, `sync.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/sync` | `sync.test.mjs`, `sync-batch.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/me` | `auth-delete-restore.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/me/restore` | `auth-delete-restore.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/me/age` | `age.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `PUT /v1/me/avatar` | `avatar.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/me/avatar` | `avatar.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/me/avatar` | `avatar.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/friends/:id/avatar` | `avatar.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/diligence/:id/avatar/:side` | `avatar.test.mjs`, `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/users/:id/avatar` | `avatar.test.mjs`, `diligence.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /media/fluent/:fluentName` | `media.test.mjs` (khói mới: ảnh có sẵn từ Gateway) |
| Gateway | `GET /media/:file` | `media.test.mjs`, `content-public-assets-cache.test.mjs` |
| Gateway | `GET /media/packs/:file` | `media.test.mjs`, `content-public-assets-cache.test.mjs` |
| Gateway | `GET /v1/me/export` | `account-export.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/practice/explain` | `explain.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/practice/generate` | `practice-drills.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/practice/grade` | `practice-drills.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/sentence/check` | `sentence-builder.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/placement/next` | `placement.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/private-events` | `private-events.test.mjs`, `private-events-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/private-events/:id` | `private-events.test.mjs`, `private-events-groups.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/private-events/sharing` | `private-event-sharing.test.mjs`, `admin-settings.test.mjs` |
| Gateway | `GET /v1/private-events/:id/board-v2` | `private-event-sharing.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/private-events/:id/sharing` | `private-event-sharing.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/private-events/sharing-v3` | `private-event-sharing.test.mjs`, `admin-settings.test.mjs` |
| Gateway | `GET /v1/private-events/:id/board-v3` | `private-event-sharing.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/private-events/:id/sharing-v3` | `private-event-sharing.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/push-capability` | `push.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/chat/push-consents/:consentId` | `push.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/chat/push-tokens` | `push.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `DELETE /v1/chat/push-tokens/:token` | `push.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/quota` | `quota.test.mjs`, `ai-quota.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/speech/transcribe` | `stt-transcribe.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/speech/synthesize` | `tts.test.mjs`, `tts-quota.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/speech/voices` | `auth.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/speech/assess` | `assessment.test.mjs`, `assessment-numbers.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /v1/diligence/xp` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/xp/choice` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/xp/compare` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/xp/start` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/xp/resume` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/xp/finish` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `POST /v1/diligence/tone` | `verified-xp-http.test.mjs`, `verified-xp-resume.test.mjs`, `data-isolation.test.mjs` |
| Gateway | `GET /ws` | `ws-auth.test.mjs`, `ws-hub.test.mjs`, `ws-limits.test.mjs` |
| Gateway | `GET /admin/v1/content/audio-coverage` | `admin-audio-overview.test.mjs` |
| Gateway | `GET /admin/v1/content/audio-review` | `admin-audio-overview.test.mjs` |
| Gateway | `GET /admin/v1/audit` | `admin-audit.test.mjs` |
| Gateway | `POST /admin/v1/auth/login` | `admin-auth.test.mjs` |
| Gateway | `POST /admin/v1/auth/totp/enroll` | `admin-auth.test.mjs` |
| Gateway | `POST /admin/v1/auth/totp/confirm` | `admin-auth.test.mjs` |
| Gateway | `POST /admin/v1/auth/totp` | `admin-auth.test.mjs` |
| Gateway | `POST /admin/v1/auth/refresh` | `admin-auth.test.mjs` |
| Gateway | `POST /admin/v1/auth/logout` | `admin-auth.test.mjs` |
| Gateway | `GET /admin/v1/blob` | `admin-feedback.test.mjs`, `admin-chat.test.mjs` |
| Gateway | `GET /admin/v1/broadcasts` | `broadcasts.test.mjs` |
| Gateway | `GET /admin/v1/broadcasts/stats` | `broadcasts.test.mjs` |
| Gateway | `POST /admin/v1/broadcasts` | `broadcasts.test.mjs` |
| Gateway | `PATCH /admin/v1/broadcasts/:id` | `broadcasts.test.mjs` |
| Gateway | `POST /admin/v1/broadcasts/:id/preview` | `broadcasts.test.mjs` |
| Gateway | `POST /admin/v1/broadcasts/:id/confirm` | `broadcasts.test.mjs` |
| Gateway | `POST /admin/v1/broadcasts/:id/cancel` | `broadcasts.test.mjs` |
| Gateway | `GET /admin/v1/chat/reports/:id` | `admin-chat.test.mjs` |
| Gateway | `GET /admin/v1/chat/reports/:id/files/:fileId/url` | `admin-chat.test.mjs` |
| Gateway | `POST /admin/v1/chat/reports/:id/resolve` | `admin-chat.test.mjs` |
| Gateway | `POST /admin/v1/chat/users/:userId/lift` | `admin-chat.test.mjs` |
| Gateway | `GET /admin/v1/content/fluent` | `admin-content-media.test.mjs` |
| Gateway | `POST /admin/v1/content/media/fluent` | `admin-content-media.test.mjs` |
| Gateway | `POST /admin/v1/content/media/upload` | `admin-content-media.test.mjs` |
| Gateway | `GET /admin/v1/content/media/:file` | `admin-content-media.test.mjs` |
| Gateway | `GET /admin/v1/content/release/preview` | `content-publish.test.mjs`, `learner-content-publish.test.mjs` |
| Gateway | `POST /admin/v1/content/release` | `content-publish.test.mjs`, `learner-content-publish.test.mjs` |
| Gateway | `GET /admin/v1/content/releases` | `content-publish.test.mjs`, `learner-content-publish.test.mjs` |
| Gateway | `POST /admin/v1/content/releases/:version/rollback` | `content-publish.test.mjs`, `learner-content-publish.test.mjs` |
| Gateway | `GET /admin/v1/content/items` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `GET /admin/v1/content/items/:id` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `POST /admin/v1/content/items` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `PUT /admin/v1/content/items/:id` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `POST /admin/v1/content/items/:id/submit` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `POST /admin/v1/content/items/:id/approve` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `POST /admin/v1/content/items/:id/reject` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `POST /admin/v1/content/items/:id/deprecate` | `admin-content.test.mjs`, `content-review-hardening.test.mjs` |
| Gateway | `GET /admin/v1/content/audio` | `admin-content-audio.test.mjs` |
| Gateway | `POST /admin/v1/content/audio` | `admin-content-audio.test.mjs` |
| Gateway | `GET /admin/v1/content/audio/:file` | `admin-content-audio.test.mjs` |
| Gateway | `POST /admin/v1/content/audio/:id/approve` | `admin-content-audio.test.mjs` |
| Gateway | `POST /admin/v1/content/audio/:id/reject` | `admin-content-audio.test.mjs` |
| Gateway | `POST /admin/v1/content/audio/synthesize` | `admin-content-audio-synthesize.test.mjs` |
| Gateway | `POST /admin/v1/content/import` | `content-import.test.mjs`, `content-import-formats.test.mjs`, `content-import-ai.test.mjs` |
| Gateway | `GET /admin/v1/content/import/:jobId` | `content-import.test.mjs`, `content-import-formats.test.mjs`, `content-import-ai.test.mjs` |
| Gateway | `POST /admin/v1/content/import/:jobId/accept` | `content-import.test.mjs`, `content-import-formats.test.mjs`, `content-import-ai.test.mjs` |
| Gateway | `GET /admin/v1/content/import/template/:template` | `content-import.test.mjs`, `content-import-formats.test.mjs`, `content-import-ai.test.mjs` |
| Gateway | `GET /admin/v1/content/export` | `content-import.test.mjs` |
| Gateway | `GET /admin/v1/queue` | `admin-feedback.test.mjs` |
| Gateway | `GET /admin/v1/feedback/:id` | `admin-feedback.test.mjs` |
| Gateway | `POST /admin/v1/feedback/:id/status` | `admin-feedback.test.mjs` |
| Gateway | `GET /admin/v1/feedback/:id/files/:fileId/url` | `admin-feedback.test.mjs` |
| Gateway | `GET /admin/v1/*` | `admin-auth.test.mjs` (trả 503 khi chưa cấu hình) |
| Gateway | `POST /admin/v1/*` | `admin-auth.test.mjs` (trả 503 khi chưa cấu hình) |
| Gateway | `PUT /admin/v1/*` | **THIẾU** ca gọi trực tiếp với cấu hình quản trị bị tắt; `admin-auth.test.mjs` kiểm GET và POST cùng nhánh |
| Gateway | `PATCH /admin/v1/*` | **THIẾU** ca gọi trực tiếp với cấu hình quản trị bị tắt; `admin-auth.test.mjs` kiểm GET và POST cùng nhánh |
| Gateway | `DELETE /admin/v1/*` | **THIẾU** ca gọi trực tiếp với cấu hình quản trị bị tắt; `admin-auth.test.mjs` kiểm GET và POST cùng nhánh |
| Gateway | `GET /admin/v1/session` | `admin-auth.test.mjs` |
| Gateway | `GET /admin/v1/jobs` | `admin-jobs.test.mjs` |
| Gateway | `POST /admin/v1/jobs/:jobId/retry` | `admin-jobs.test.mjs` |
| Gateway | `GET /admin/v1/metrics` | `admin-metrics.test.mjs`, `admin-metrics-periods.test.mjs` |
| Gateway | `GET /admin/v1/metrics/health` | `admin-metrics.test.mjs`, `admin-metrics-periods.test.mjs` |
| Gateway | `GET /admin/v1/private-events` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `GET /admin/v1/private-events/management` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `POST /admin/v1/private-events` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `PUT /admin/v1/private-events/:id` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `POST /admin/v1/private-events/:id/reject` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `POST /admin/v1/private-events/:id/cancel` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `POST /admin/v1/private-events/:id` | `private-event-management.test.mjs`, `private-events.test.mjs` |
| Gateway | `GET /admin/v1/settings` | `admin-settings.test.mjs`, `admin-runtime-settings.test.mjs` |
| Gateway | `PUT /admin/v1/settings` | `admin-settings.test.mjs`, `admin-runtime-settings.test.mjs` |
| Gateway | `GET /admin/v1/staff` | `admin-staff.test.mjs` |
| Gateway | `POST /admin/v1/staff` | `admin-staff.test.mjs` |
| Gateway | `POST /admin/v1/staff/:id` | `admin-staff.test.mjs` |
| Gateway | `GET /admin/v1/stats` | `admin-stats.test.mjs` |
| Gateway | `GET /admin/v1/users` | `admin-users.test.mjs` |
| Gateway | `GET /admin/v1/users/:id` | `admin-users.test.mjs` |
| Gateway | `GET /admin/v1/users/:id/avatar/url` | `admin-users.test.mjs` |
| Gateway | `POST /admin/v1/users/:id/avatar/remove` | `admin-users.test.mjs` |
| Gateway | `POST /admin/v1/users/:id/name/reset` | `admin-users.test.mjs` |
| Gateway | `POST /admin/v1/users/:id/handle/reset` | `admin-users.test.mjs` |
| Gateway | `POST /admin/v1/users/:id/lock` | `admin-users.test.mjs` |
| Gateway | `POST /admin/v1/users/:id/unlock` | `admin-users.test.mjs` |

## Duy trì ma trận

Chạy `node tools/kiem-ma-tran-route.mjs` tại gốc repo. Job `core` đối chiếu cột 1 và 2 theo đúng tên phần, phương thức và route, kể cả route khai báo sau cờ tính năng. Khi thêm hoặc đổi route, cập nhật một dòng tương ứng và dẫn đến bài kiểm thực sự chạy nhánh liên quan. Ghi **THIẾU** nếu còn khoảng trống và ghi điều kiện chạy nếu bài dùng cờ. Với cách khai báo hay prefix Gateway mới, cập nhật bộ đọc route cùng thay đổi.
