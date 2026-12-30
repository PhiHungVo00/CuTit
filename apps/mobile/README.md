# Bé Cu Tít — React Native (bản làm thử)

Đây là **bản làm thử** dùng React Native 0.88, Re.Pack 5.5.1 + Rspack (thay Metro). APK debug đóng sẵn JS bundle nên chạy được không cần dev server.

## Cài đặt

```sh
npm install
```

## Kiểm tra kiểu

```sh
npm run typecheck
```

## Build APK (debug)

```sh
cd android && ./gradlew assembleDebug
```

Trên Windows dùng `gradlew.bat assembleDebug`. APK nằm ở `android/app/build/outputs/apk/debug/app-debug.apk`.

## Build iOS Simulator (React Native, cùng mã TypeScript)

Yêu cầu Mac + Xcode và CocoaPods. Tại thư mục gốc, chạy pnpm install và build các
gói dùng chung/Gateway như workflow `.github/workflows/mobile-rn-ios.yml`, rồi:

```sh
cd apps/mobile
npm ci
cd ios
pod install
xcodebuild -workspace BeCuTit.xcworkspace -scheme BeCuTit -configuration Debug \
  -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO FORCE_BUNDLING=1 \
  GATEWAY_URL=http://localhost:4030 build
```

Bản Debug đóng sẵn JS (Simulator với `FORCE_BUNDLING=1` hoặc thiết bị iOS)
dùng bundle production Re.Pack, giống APK đóng sẵn, vì không có dev server/HMR.
Native vẫn là Debug; Debug Simulator không `FORCE_BUNDLING` vẫn dùng dev server
như bình thường. Cấu hình Release không đổi.

Debug Simulator mặc định trỏ localhost:4030. Chạy Gateway thật cổng 4030 trước
khi mở app. Release bắt buộc truyền `GATEWAY_URL=https://<gateway>` vào Xcode
build settings; không truyền khóa AI, token hoặc tài khoản vào client. App tự
kiểm URL lúc mở và vẫn dùng iOS Keychain cho phiên đăng nhập.
Workflow iOS RN dùng máy macOS tiêu chuẩn GitHub để chạy XCUITest với Gateway
thử trong RAM, không ký app và không cần tài khoản Apple. Chưa phải bản iPhone
phát hành; các tích hợp iOS như Google Sign-in, push và phân phối cập nhật riêng
vẫn cần hoàn tất/kiểm trên thiết bị thật.
