# Ký APK bằng keystore chung của nhóm

**Vì sao:** Đăng nhập Google (OAuth) và Firebase nhận app theo **mã SHA-1 của chứng chỉ ký**. Nếu mỗi người build bằng khóa debug riêng của máy mình thì SHA-1 mỗi máy một khác và đăng nhập Google chỉ chạy trên máy đã đăng ký. Cả nhóm dùng **một keystore chung** nên mọi APK có cùng SHA-1.

> ⚠️ **KHÔNG BAO GIỜ commit keystore (`.jks`, `.keystore`) hay tệp `android-signing.properties`.** Repo này công khai. Mật khẩu keystore không được ghi vào tài liệu, issue, PR, nhật ký hay tin nhắn. Lộ keystore = người lạ ký được app giả mạo cùng chứng chỉ.

## 1. Cách hoạt động

`apps/host-shell/android/app/build.gradle` đọc tệp thông tin ký **lúc build, trên máy bạn**:

- Đường dẫn: biến môi trường `BECUTIT_SIGNING_PROPERTIES`; nếu không đặt thì `~/.becutit/signing/android-signing.properties`.
- Tệp có 4 khóa: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`. (`storeFile` có thể bắt đầu bằng `~`, hoặc là đường dẫn tương đối so với thư mục chứa tệp properties.)
- **Có tệp và đủ 4 khóa** ⇒ cả `debug` và `release` được ký bằng keystore chung.
- **Không có tệp, thiếu khóa, hoặc có properties nhưng chưa có tệp keystore** ⇒ Gradle quay về như cũ: debug ký bằng khóa debug của Android, release không ký. Build không hỏng.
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

Không đổi lệnh: `pnpm --filter @vietlearning/host-shell android:apk:win` (debug) hoặc `android:release:win`. Khi có tệp properties, APK debug và release đều mang chứng chỉ chung; release đã ký có tên `app-<flavor>-release.apk` (không còn hậu tố `-unsigned`).

## 6. Kiểm trước khi commit

- `git status` không có `.jks`, `.keystore`, `android-signing.properties` (`.gitignore` gốc đã chặn ba loại này; kiểm bằng `git check-ignore -v tên-tệp`).
- `git diff` chỉ chứa tên biến và đường dẫn, không có mật khẩu.
