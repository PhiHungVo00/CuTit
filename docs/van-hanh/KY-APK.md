# Ký APK bằng keystore chung của nhóm

**Vì sao:** Đăng nhập Google (OAuth) và Firebase nhận app theo **mã SHA-1 của chứng chỉ ký**. Nếu mỗi người build bằng khóa debug riêng của máy mình thì SHA-1 mỗi máy một khác và đăng nhập Google chỉ chạy trên máy đã đăng ký. Cả nhóm dùng **một keystore chung** nên mọi APK có cùng SHA-1.

> ⚠️ **KHÔNG BAO GIỜ commit keystore (`.jks`, `.keystore`) hay tệp `android-signing.properties`.** Repo này công khai. Mật khẩu keystore không được ghi vào tài liệu, issue, PR, nhật ký hay tin nhắn. Lộ keystore = người lạ ký được app giả mạo cùng chứng chỉ.

## 1. Cách hoạt động

`apps/host-shell/android/app/build.gradle` đọc tệp thông tin ký **lúc build, trên máy bạn**:

- Đường dẫn: biến môi trường `BECUTIT_SIGNING_PROPERTIES`; nếu không đặt thì `~/.becutit/signing/android-signing.properties`.
- Tệp có 4 khóa: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`. (`storeFile` có thể bắt đầu bằng `~`, hoặc là đường dẫn tương đối so với thư mục chứa tệp properties.)
- **Có tệp và đủ 4 khóa** ⇒ cả `debug` và `release` được ký bằng keystore chung.
- **Không có tệp, thiếu khóa, hoặc có properties nhưng chưa có tệp keystore** ⇒ Gradle ký debug bằng khóa debug của Android và tạo release chưa ký. Script phát hành sẽ dừng, trừ khi chọn rõ chế độ thử cục bộ ở mục 5.
- Đầu mỗi lần build Gradle in một dòng `Ký APK: …` cho biết đang dùng keystore chung hay khóa debug (chỉ in đường dẫn). Thấy "KHÓA DEBUG" mà bạn muốn khóa chung ⇒ kiểm lại đường dẫn. Đường dẫn chấp nhận `~`, và trên Windows cả dạng Git Bash `/c/Users/...`.

Keystore chung hiện ở `~/.becutit/signing/becutit-android.jks` (alias `becutit`), do chủ dự án giữ. Thành viên khác xin chủ dự án gửi qua kênh riêng tư (không qua Git, không qua kênh công khai), đặt vào cùng thư mục rồi tạo tệp properties.

## 2. Tạo keystore mới (chỉ khi cần khóa riêng, hoặc làm lại từ đầu)

Dùng `keytool` của JDK 21 (PowerShell):

```powershell
$dir = "$HOME\.becutit\signing"
New-Item -ItemType Directory -Force $dir | Out-Null
keytool -genkeypair -v -keystore "$dir\becutit-android.jks" -alias becutit -keyalg RSA -keysize 2048 -validity 10000
```

`keytool` hỏi mật khẩu (tự đặt, đủ dài, lưu vào trình quản lý mật khẩu) và thông tin tổ chức. Sau đó tạo `$dir\android-signing.properties` bằng trình soạn thảo, có 4 dòng `storeFile=…`, `storePassword=…`, `keyAlias=becutit`, `keyPassword=…` (điền mật khẩu bạn vừa đặt).

Lưu ý: keystore **mới** ⇒ SHA-1 **mới**; app đã cài bằng khóa cũ phải gỡ rồi cài lại (Android không cho cập nhật đè khác chứng chỉ), và phải đăng ký SHA-1 mới ở bước 4.

## 3. Lấy SHA-1 của keystore hoặc của APK

Từ keystore (hỏi mật khẩu, tự nhập, đừng ghi vào lệnh):

```powershell
keytool -list -v -keystore "$HOME\.becutit\signing\becutit-android.jks" -alias becutit
```

Từ APK đã build (kiểm APK có đúng khóa chung không):

```powershell
keytool -printcert -jarfile apps\host-shell\android\app\build\outputs\apk\play\debug\app-play-debug.apk
```

Tìm dòng `SHA1:`. SHA-1 của khóa chung hiện tại: `A6:AF:10:27:B1:E3:C7:95:68:B2:7F:EB:6B:6F:01:E7:0E:19:5A:8A` (mã vân tay chứng chỉ là thông tin công khai, không phải bí mật).

## 4. Đăng ký SHA-1 mới (chỉ khi dùng keystore mới)

1. **Google OAuth:** Google Cloud Console → dự án `be-cu-tit` → *APIs & Services* → *Credentials* → tạo (hoặc sửa) *OAuth client ID* loại **Android**: package `vn.edu.uit.becutit`, dán SHA-1.
2. **Firebase:** Firebase console → dự án `be-cu-tit` → *Project settings* → app Android `vn.edu.uit.becutit` → *Add fingerprint* → dán SHA-1. Nếu có tải lại `google-services.json` thì đặt ở `apps/host-shell/android/app/` (đã bị `.gitignore` chặn, không commit).

## 5. Build

Debug không thay đổi: `pnpm --filter @vietlearning/host-shell android:apk:win`.

**Bản phát hành:** cần Node 24.2+, JDK 21, Android SDK Build Tools (aapt và apksigner), `VITE_GATEWAY_URL` HTTPS và biến môi trường `BECUTIT_RELEASE_CERT_SHA256`. Đây là **vân tay SHA-256 của chứng chỉ ký tin cậy** do chủ phát hành đối chiếu từ hồ sơ ký độc lập: 64 chữ số hex, có thể có dấu hai chấm giữa từng byte. Không lấy từ chính tệp đang kiểm, không dùng SHA-1 ở mục 3 hoặc SHA-256 của tệp APK. Không cần đưa khóa riêng hay mật khẩu vào lệnh.

- `pnpm --filter @vietlearning/host-shell android:release:win -Flavor apk`: bản cài tay, cần `APK_DOWNLOAD_HOSTS` khớp Gateway. `-Flavor play` kiểm riêng bản Play, không tạo manifest tải trực tiếp. Bản phát hành không dùng `-SkipWeb`.
- Khi xuất manifest, thêm `-ReleaseManifest apps/landing/apk-release.json -ApkUrl https://…/becutit.apk`. Cả lệnh này và chạy riêng `node scripts/apk-manifest.mjs` đều kiểm APK trước khi ghi. Nếu kiểm thất bại phải dừng phát hành; manifest cũ không đại diện cho lần build mới.
- Kiểm lại một APK có sẵn, không ghi tệp, từ `apps/host-shell`: `node scripts/apk-manifest.mjs --apk "<đường dẫn.apk>" --verify-only --flavor apk`.
- Chỉ khi thiếu cấu hình ký và muốn dựng thử nội bộ: `-Release -AllowUnsignedLocal` với `build-apk.ps1`. Tệp chưa ký bị gắn nhãn, không tạo manifest, không phân phối. Cờ này không bỏ kiểm chữ ký của tệp đã ký.

Cổng kiểm dùng [apksigner verify](https://developer.android.com/tools/apksigner) và đối chiếu đúng một chứng chỉ. Nếu cần quay vòng khóa hoặc ký nhiều chứng chỉ, phải duyệt chính sách mới trước. Script còn kiểm gói, phiên bản, quyền theo flavor, cờ debug Android, cấu hình WebView và danh sách host của bản cài tay bên trong APK. Kiểm thành công không thay cho thử cài mới và nâng cấp trên máy thật.

## 6. Kiểm trước khi commit

- `git status` không có `.jks`, `.keystore`, `android-signing.properties` (`.gitignore` gốc đã chặn ba loại này; kiểm bằng `git check-ignore -v tên-tệp`).
- `git diff` chỉ chứa tên biến và đường dẫn, không có mật khẩu.
