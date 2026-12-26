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
