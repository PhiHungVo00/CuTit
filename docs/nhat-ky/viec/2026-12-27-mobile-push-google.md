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

## 2. Các bước chủ dự án phải tự làm (KHÔNG commit khóa vào repo)

### A. Cấu hình Firebase Cloud Messaging (cho thông báo đẩy)
1. Vào [Firebase Console](https://console.firebase.google.com/) → mở hoặc tạo dự án cho Bé Cu Tít.
2. Thêm ứng dụng Android với **Package name** đúng là: `vn.edu.uit.becutit.rn`.
3. Tải tệp `google-services.json` về và đặt tại:
   ```
   apps/mobile/android/app/google-services.json
   ```
   *(Kiểm tra `.gitignore` để bảo đảm không commit tệp này nếu repo công khai.)*
4. Ở phía Gateway (`~/.becutit/gateway.env`, **không** để trong repo), cấu hình dịch vụ FCM (service account / project ID theo tài liệu Gateway) và bật cờ `push` trong trang quản trị `apps/admin`.
5. Build lại APK Android: Gradle sẽ tự động áp plugin `com.google.gms.google-services` khi thấy `google-services.json`, và các thẻ bật thông báo đẩy trong app sẽ tự hiện.

### B. Cấu hình Google OAuth & Credential Manager (cho đăng nhập Google)
1. Lấy **SHA-1** của keystore dùng để ký APK:
   - Với **debug keystore** mặc định của `apps/mobile`:
     ```powershell
     keytool -list -v -keystore apps\mobile\android\app\debug.keystore -alias androiddebugkey -storepass android -keypass android
     ```
   - Hoặc dùng Gradle (trên Windows PowerShell, đặt `JAVA_HOME` trỏ tới JDK 21):
     ```powershell
     cd apps\mobile\android
     .\gradlew.bat signingReport
     ```
   - Với **release / upload keystore** riêng (nếu phát hành Play Store): thay đường dẫn keystore và alias tương ứng (không dán mật khẩu vào chat/repo).
2. Vào [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials**:
   - Tạo **OAuth client ID** loại **Android** với Package name `vn.edu.uit.becutit.rn` và dán **SHA-1** vừa lấy ở bước 1.
   - Tạo (hoặc dùng chung với web) **OAuth client ID** loại **Web application**. Sao chép **Client ID** (dạng `<số>-<chuỗi>.apps.googleusercontent.com`) — **KHÔNG** cần Client Secret trên app.
3. Cấu hình Web Client ID cho Gateway: đặt `GOOGLE_WEB_CLIENT_ID=<web-client-id>` trong `~/.becutit/gateway.env`.
4. Truyền cùng Web Client ID đó khi build app Android (chọn một cách):
   - Gradle property:
     ```powershell
     .\gradlew.bat :app:assembleDebug -PgoogleWebClientId=<web-client-id>
     ```
   - Hoặc biến môi trường `GOOGLE_WEB_CLIENT_ID` (hoặc `VITE_GOOGLE_WEB_CLIENT_ID`).
   *(Khi không truyền biến này, app vẫn build và chạy bình thường, nút "Tiếp tục với Google" sẽ tự ẩn giống bản web.)*

---

## 3. Phạm vi & Lưu ý
- Không sửa `packages/`, `apps/gateway`, hay web (`apps/host-shell`, `apps/mfe-*`).
- Chưa commit/push git.
- Chưa kiểm thử end-to-end với `google-services.json` thật / tài khoản Google thật vì môi trường không có tệp khóa Firebase hay OAuth client ID.
- Chưa nghiệm thu trực tiếp trên thiết bị thật Android 15 (chỉ kiểm tĩnh + Jest + biên dịch APK debug x86_64).
