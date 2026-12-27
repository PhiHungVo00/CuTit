# 2026-12-27 — Mobile RN: bàn phím Android 15, FCM push và Google Credential Manager

## 1. Đã thực hiện

### Mục (1): Sửa bàn phím mềm che ô soạn tin trên Android 15 edge-to-edge
- **`apps/mobile/android/app/src/main/java/com/vn.edu.uit.becutit.rn/MainActivity.kt`**: thêm `onCreate` gắn `ViewCompat.setOnApplyWindowInsetsListener` trên `android.R.id.content` (Android 11+/15+ edge-to-edge) để bù `maxOf(0, ime - bars)` vào `paddingBottom`, giữ nguyên `insets` cho `SafeAreaProvider`.
- **`apps/mobile/src/chat/ChatScreen.tsx`**: đổi khung ngoài sang `<KeyboardAvoidingView behavior="padding" testID="tutor-chat-avoiding">` và tự cuộn xuống cuối khi bàn phím hiện nếu đang theo dõi tin mới (`follow.current`).
- **`apps/mobile/src/friends/SocialChat.tsx`**: đổi `KeyboardAvoidingView` từ `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` sang `behavior="padding"` và tự cuộn xuống cuối khi bàn phím hiện nếu đang ở cuối (`atBottomRef.current`).

### Mục (2): Thông báo đẩy FCM (native Kotlin + JS)
- **Gradle có điều kiện** (`apps/mobile/android/build.gradle`, `apps/mobile/android/app/build.gradle`): chỉ thêm classpath & `apply plugin: "com.google.gms.google-services"` khi `apps/mobile/android/app/google-services.json` tồn tại và không rỗng. Thêm dependency `com.google.firebase:firebase-messaging:24.1.0` để code Kotlin luôn biên dịch sạch cả khi không có `google-services.json`.
- **Native Kotlin (`vn.edu.uit.becutit.rn.push`)**:
  - `NotificationChannels.kt`: tạo 4 kênh `messages`, `calls`, `friends`, `announcements` idempotent.
  - `PushRules.kt`: lọc & chuẩn hóa thông báo tin nhắn (ẩn nội dung mặc định), cuộc gọi đến/kết thúc, thông báo hàng loạt (`targetPath` whitelist), nonce chống giả mạo nút Trả lời/Từ chối.
  - `PushConsentStore.kt`: tách riêng đồng ý chat/gọi (`social-push-v1`) và thông báo hàng loạt (`announcement-push-v1`) trong `noBackupFilesDir`, hàng đợi thu hồi bền vững, không lưu FCM token xuống đĩa, `CallNonces`.
  - `PushEventStore.kt`: hàng đợi sự kiện mở app nguội (`opens`, `callActions`) và phát sự kiện về JS.
  - `CuTitFirebaseMessagingService.kt`: kiểm đồng ý ở phía Android trước khi vẽ thông báo hoặc chuyển về JS; hỗ trợ `call_end`, `call` (nút Trả lời/Từ chối kèm nonce), `msg`, `friend`, `feedback`, `announcement`.
  - `PushModule.kt` & `PushPackage.kt`: kiểm tra `FirebaseApp.getApps(context).isNotEmpty()` an toàn (thiếu `google-services.json` ⇒ `isConfigured() = false`, `register()`/`unregister()` là no-op, không sập), xin/mở Cài đặt quyền `POST_NOTIFICATIONS`, quản lý consent riêng, `handleLaunchIntent` (bỏ intent đã thu hồi đồng ý và lọc nonce cuộc gọi).
- **Manifest & đăng ký**: thêm `CuTitFirebaseMessagingService`, `default_notification_channel_id`, `<data android:scheme="becutit" android:host="app" />`, đăng ký `PushPackage` trong `MainApplication.kt`, xử lý `onCreate`/`onNewIntent`/`onResume`/`onStop` trong `MainActivity.kt`.
- **JS (`apps/mobile/src/push/`)**:
  - `nativePush.ts`, `pushLogic.ts`, `pushWiring.ts`, `PushPromptCard.tsx`.
  - Tự ẩn thẻ `SocialPushCard` và `AnnouncementPushCard` khi `configured === false` (thiếu `google-services.json`).
  - Gắn `SocialPushCard` ở `InboxPage` (`SocialChat.tsx`), gắn `SocialPushCard revokeOnly` + `AnnouncementPushCard` ở `PrivacySettingsPage` (`SettingsPages.tsx`), gắn `startPushWiring` + `PushBanner` + chặn deep link `becutit://app/...` khi chưa đồng ý trong `App.tsx`.
  - Bổ sung `@vietlearning/contracts/api/broadcasts` trong `apps/mobile/tsconfig.json` và hỗ trợ `becutit://app/...` theo danh sách cố định trong `apps/mobile/src/shell/deepLink.ts`.

### Mục (3): Đăng nhập Google bằng Android Credential Manager
- **Gradle** (`apps/mobile/android/app/build.gradle`): đọc `GOOGLE_WEB_CLIENT_ID` từ gradle property `googleWebClientId`, env `GOOGLE_WEB_CLIENT_ID` hoặc `VITE_GOOGLE_WEB_CLIENT_ID` → `BuildConfig.GOOGLE_WEB_CLIENT_ID`. Thêm dependency `androidx.credentials:credentials:1.5.0`, `androidx.credentials:credentials-play-services-auth:1.5.0`, `com.google.android.libraries.identity.googleid:googleid:1.1.1`.
- **Native Kotlin (`vn.edu.uit.becutit.rn.auth`)**: `GoogleSignInModule.kt` & `GoogleSignInPackage.kt` dùng `CredentialManager` + `GetGoogleIdOption` (nonce một lần từ Gateway, không ghi log ID token/email), đăng ký trong `MainApplication.kt`.
- **JS**:
  - `apps/mobile/src/auth/googleSignIn.ts`: kiểm `isGoogleSignInAvailable()`, chuẩn hóa lỗi (`cancelled`, `no_account`, `unavailable`, `failed`).
  - `apps/mobile/src/auth/session.ts`: gắn `setGoogleIdTokenProvider`, export `isGoogleSignInAvailable`, `signInWithGoogle`, `mergeAccount`.
  - `apps/mobile/src/screens/LoginScreen.tsx`: ẩn hoàn toàn nút Google khi thiếu `GOOGLE_WEB_CLIENT_ID`; khi có thì hiện nút Google + xử lý `needs_merge` (đẩy hàng đợi khách trước khi gọi `/v1/me/merge`), `restorable`, và hủy im lặng (`google_cancelled`).

### Kiểm thử mới
- `apps/mobile/__tests__/pushAndGoogle.test.tsx`: test `pushOpenPath`, `bannerTarget`, `deepLinkRoute`, `createPushConsent` (thiếu `google-services.json`), tách riêng đồng ý chat/thông báo hàng loạt, `createCallActionHandler`, `googleSignIn` (ẩn khi thiếu client ID, trả token, ánh xạ lỗi).

---

## 2. Cấu hình app RN trong dự án Firebase hiện có

- Dùng Firebase CLI đã có qua npx và phiên đăng nhập có sẵn. Máy có JDK 21, Android SDK, ADB và AVD `BeCuTit_Pixel_API35`. Không tìm thấy `gcloud`. Không cài công cụ toàn cục.
- Đã kiểm tra app Capacitor `vn.edu.uit.becutit` thuộc dự án `be-cu-tit`, rồi thêm app Android `vn.edu.uit.becutit.rn` và đăng ký SHA-1 của khóa thử riêng. Keystore PKCS12 và mật khẩu đã mã hóa bằng Windows DPAPI nằm tại `%USERPROFILE%\.becutit\rn`.
- Bản debug nhận khóa thử qua `rnTestKeystore` và `rnTestKeystorePassword`, hoặc `BECUTIT_RN_TEST_KEYSTORE` và `BECUTIT_RN_TEST_KEYSTORE_PASSWORD`. Alias là `becutit-rn-test`. Nếu thiếu đường dẫn thì bản debug dùng cấu hình ký mặc định. Chỉ đăng ký chữ ký của khóa thử riêng với Firebase.
- Đã tải `apps/mobile/android/app/google-services.json`, xác minh dự án và package rồi kiểm tra bằng `git check-ignore`. Dùng Web Client ID có sẵn của `be-cu-tit` cho `googleWebClientId`.
- Kiểm thử `pnpm --dir apps/mobile exec jest --runInBand pushAndGoogle.test.tsx` đạt 8/8.
- Khi chạy `login:list --json`, Firebase CLI trả thông tin xác thực trong đầu ra công cụ. Đã báo chủ dự án thu hồi quyền truy cập Firebase CLI trong Tài khoản Google.

### Phụ thuộc khi tích hợp Gateway hoặc CI

- Để gửi thông báo qua Gateway, môi trường triển khai cần FCM cùng dự án và cờ `push` trong trang quản trị.
- Để xác thực ID token, Gateway cần chấp nhận Web Client ID đã dùng để build APK. Nếu CI build APK có hai tính năng này thì cấp `google-services.json`, Web Client ID và khóa ký phù hợp qua cấu hình CI. Cần đăng ký SHA-1 của chứng chỉ ký phát hành trước khi dùng Google trên bản phát hành.

## 3. Phạm vi

- Chỉ sửa `apps/mobile` và nhật ký này. Không deploy, đổi cấu hình Gateway, đổi secret CI, gọi GitHub, commit hoặc push. Không đăng nhập Google trên AVD.

## 4. Dựng APK x86_64 và kiểm thử trên AVD `BeCuTit_Pixel_API35`

### Lỗi gặp phải và cách sửa (chỉ trong `apps/mobile`)
- **App sập khi mở (`[runtime not ready]: TypeError: undefined is not a function`)**:
  1. `apps/mobile/node_modules/zod` trên máy còn bản cũ `3.25.76` dù `apps/mobile/package.json` và `package-lock.json` đều là `^4.6.7` / `4.6.7` (thiếu `z.guid` mà `packages/contracts/src/api/wire-formats.ts` dùng). Đã đồng bộ lại `apps/mobile/node_modules/zod` sang `4.6.7` từ `node_modules/.pnpm/zod@4.6.7/node_modules/zod` có sẵn trong repo (không sửa `package.json`/`package-lock.json`).
  2. **`apps/mobile/rspack.config.mjs`**: `workspaceAliases` ưu tiên `dist/` trước `src/`, làm bundle trộn `packages/contracts/dist/api/*.js` cũ (Zod 3, gọi `.innerType()`) với `packages/contracts/src/api/wire-formats.ts` (Zod 4). Đã đổi dòng `existsSync(built) ? built : source` → `existsSync(source) ? source : built`.
- Lần build Gradle đầu bị lỗi khóa tệp `.tmp` của `:callstack_repack:buildCMakeDebug[x86_64]` do một tiến trình `gradlew` khác đang chạy sẵn (PID 19852, khởi động trước phiên này). Đợi tiến trình đó thoát rồi build lại thành công.

### Dựng và xác minh APK
- Giải mã mật khẩu DPAPI (`%USERPROFILE%\.becutit\rn\becutit-rn-test.dpapi`, định dạng hex DPAPI `CurrentUser`, plaintext UTF-16LE) trong bộ nhớ PowerShell, kiểm tra mở được keystore `becutit-rn-test.p12` alias `becutit-rn-test` bằng `keytool` (mã thoát 0).
- Đọc `client_id` của `oauth_client` có `client_type = 3` (thuộc client `vn.edu.uit.becutit.rn`) từ `apps/mobile/android/app/google-services.json`, truyền qua biến môi trường `GOOGLE_WEB_CLIENT_ID` cùng `BECUTIT_RN_TEST_KEYSTORE` và `BECUTIT_RN_TEST_KEYSTORE_PASSWORD` (không in, không ghi vào tệp hay dòng lệnh).
- Lệnh: `.\gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64 --no-daemon` → `BUILD SUCCESSFUL` (2m 9s).
- Xác minh đầu ra:
  - APK: `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (76.654.610 bytes, chỉ có ABI `x86_64`).
  - `apksigner verify --print-certs`: đạt; SHA-1 chứng chỉ khớp khóa thử `becutit-rn-test.p12`.
  - `BuildConfig.GOOGLE_WEB_CLIENT_ID` khớp giá trị `client_type = 3`.
  - Tài nguyên Firebase (`google_app_id`, `gcm_defaultSenderId`, `project_id`, `google_api_key`) đều có trong APK; logcat ghi `FirebaseApp initialization successful`.
  - `git check-ignore`: `apps/mobile/android/app/google-services.json` bị git bỏ qua.

### Kiểm thử trên AVD `BeCuTit_Pixel_API35` (`emulator-5580`)
- Máy ảo `emulator-5580` (`BeCuTit_Pixel_API35`, x86_64, Android 15) đã đang chạy sẵn từ trước phiên (không bật `-read-only` nên không mở thêm bản thứ hai được), nên đã tái sử dụng để cài và kiểm, và **không** tắt `emulator-5580` do không phải tiến trình do phiên này mở.
- Cài `app-debug.apk`, cấp `POST_NOTIFICATIONS`, mở app nguội: vào được màn hình chính bình thường, không còn redbox.
- **Nút Google hiện**: Hồ sơ → Đăng nhập hiện nút `Tiếp tục với Google` (`login-google`). **Không** bấm và **không** đăng nhập tài khoản Google nào.
- **Thẻ bật thông báo hiện & đăng ký lấy được FCM token**: dựng tạm máy chủ HTTP giả lập cục bộ chỉ nghe `127.0.0.1:4030` (khớp `http://10.0.2.2:4030` của bản debug; bỏ ngay `token` sau khi kiểm độ dài, không in/lưu), tạo tài khoản thường giả lập, vào Hồ sơ → Cài đặt → Quyền riêng tư:
  - Hiện thẻ `Tin tức từ Bé Cu Tít` và nút `Bật thông báo`.
  - Bấm `Bật thông báo` → app gọi `FirebaseMessaging.getInstance().token` thành công và gửi `PUT /v1/push/announcements` hợp lệ (`ok: true`, `platform: android`, độ dài token 142 ký tự; không in token). Giao diện đổi sang `Đang bật trên thiết bị này. Đăng xuất sẽ tự tắt.` + nút `Tắt thông báo`.
  - Bấm `Tắt thông báo` → gửi `DELETE /v1/push/announcements/*` (`announcementsOptIn: false`), giao diện trở lại mặc định tắt.
  - Ghi nhận nhỏ (chưa sửa): lúc bấm bật lần đầu, máy chủ giả lập nhận 2 request `PUT /v1/push/announcements` cùng lúc (có thể do `onNewToken` và `register()` cùng phát trước khi request đầu hoàn tất; PUT vốn idempotent).
- Chưa kiểm: đăng nhập Google thật (đúng yêu cầu), nhận thông báo đẩy từ Gateway thật (cần Gateway có FCM cùng dự án và cờ quản trị `push`), thẻ `SocialPushCard` trên `/tin-nhan` (màn Bạn bè cần tài khoản/mạng để vào danh sách tin nhắn).
- Đã dọn dẹp: tắt máy chủ giả lập `mock-gw.mjs` do phiên này mở, xóa dữ liệu thử của app (`pm clear vn.edu.uit.becutit.rn`) và xóa tệp dump UI tạm trên AVD. Gradle chạy `--no-daemon` nên tự dừng. Chưa tắt `emulator-5580` vì đã chạy sẵn từ trước phiên.
