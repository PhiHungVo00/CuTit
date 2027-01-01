# Nhật ký việc: Phát hiện mất mạng tức thời trên app React Native

- **Ngày:** 2027-01-01
- **Người/phiên agent:** Gemini Helium (High) — worktree `CuTit-rn-mang` (chỉ sửa tệp, không chạy lệnh).

## Mục tiêu & việc đã làm

Đưa sự kiện mạng của hệ điều hành (Android & iOS) từ `@react-native-community/netinfo` (12.1.6, MIT, đã cài sẵn trong `apps/mobile/package.json` và `package-lock.json`) vào `apps/mobile/src/shell/networkStatus.ts` và nối với `ServiceNotice.tsx` để băng ngoại tuyến và mọi màn dùng `useOnlineStatus()` cập nhật ngay khi bật/tắt chế độ máy bay.

1. **`apps/mobile/src/shell/networkStatus.ts`:**
   - Thêm hàm thuần `onlineFromNetInfo(state)`: trả `null` khi trạng thái thiếu, `type === 'unknown'` (gồm cả trường hợp Android trả `{ type: 'unknown', isConnected: false }` khi chưa rõ loại kết nối trong `ConnectivityReceiver.java`), hoặc `isConnected` không phải `boolean` — nhờ đó trạng thái chưa biết/`null` KHÔNG bị coi là mất mạng.
   - Chỉ đọc `type` và `isConnected`, **không** dùng `isInternetReachable` (vì khi tắt reachability chủ động, JS của NetInfo luôn gán `isInternetReachable = false` trên iOS và khi native không trả boolean).
   - Gọi `NetInfo.configure({ reachabilityShouldRun: () => false, useNativeReachability: true })` một lần duy nhất trước `addEventListener`, tắt hoàn toàn việc thư viện tự gọi URL bên thứ ba (`https://clients3.google.com/generate_204`).
   - Cố ý **không** truyền `shouldFetchWiFiSSID: false` vào `NetInfo.configure(...)`: đã kiểm tra mã nguồn `RNCNetInfo.mm` dòng 161 (`if (self.config && self.config[@"shouldFetchWiFiSSID"])`), trong Objective-C `@(NO)` vẫn là đối tượng khác `nil` nên truyền `false` lại vô tình bật `NEHotspotNetwork.fetchCurrent`.
   - Thêm `startNetworkStatus()` và `onNetworkReconnect(listener)`, tự động ref-count listener qua `useOnlineStatus()` (dùng `subscribeOnline` và `isOnlineNow` ổn định ở mức module để `useSyncExternalStore` không gỡ/gắn lại NetInfo ở mỗi render), và gọi `NetInfo.refresh()` khi `AppState` chuyển sang `'active'` (bù việc `SCNetworkReachability` trên iOS không bắn sự kiện khi đang ở nền).
   - Giữ trạng thái offline từ lỗi API khi Wi-Fi lặp lại sự kiện `isConnected: true` (tránh nhấp nháy băng); chỉ gỡ khi OS đi qua `false -> true`, khi trạng thái OS đầu tiên là `true` lúc trước đó bị đánh dấu offline, hoặc khi gọi API thành công (`reportNetworkOutcome()`).
2. **`apps/mobile/src/shell/ServiceNotice.tsx`:**
   - Đổi `offline` cục bộ (`useState(false)`) sang `!useOnlineStatus()` để băng ngoại tuyến hiện/ẩn ngay lập tức theo sự kiện OS.
   - Lắng nghe `onNetworkReconnect` để hỏi lại `/v1/app/version` ngay khi có mạng lại; nếu có request cũ đang bay thì đặt cờ `recheckPending` để lỗi `offline` của request cũ không ghi đè lại thành mất mạng và sẽ hỏi lại ngay khi request cũ kết thúc.
3. **Mock Jest:**
   - Thêm `apps/mobile/jest.setup.js` require thẳng `@react-native-community/netinfo/jest/netinfo-mock.js` và nối vào `apps/mobile/jest.config.js` (giữ nguyên `...rnPreset.setupFiles`) để mọi test import `networkStatus`, `ServiceNotice` hay `ProfileScreen` không crash vì thiếu `NativeModule.RNCNetInfo`.
   - Đã bỏ và xóa `apps/mobile/__mocks__/@react-native-community/netinfo.js` (tránh đệ quy `Maximum call stack size exceeded` khi `jest.setup.js` require lại chính nó).
4. **Kiểm tra cấu hình nền tảng (không cần sửa):**
   - `apps/mobile/react-native.config.js`: chỉ khai báo `commands` cho Re.Pack, không chặn autolinking. Android `settings.gradle` / `app/build.gradle` dùng `autolinkLibrariesFromCommand()` / `autolinkLibrariesWithApp()`; iOS `Podfile` dùng `use_native_modules!`. NetInfo 12.1.6 có sẵn `codegenConfig` (`RNCNetInfoSpec`) và `react-native-netinfo.podspec` hỗ trợ New Arch + iOS 14+.
   - `apps/mobile/android/app/src/main/AndroidManifest.xml`: đã có sẵn `android.permission.ACCESS_NETWORK_STATE`. `ACCESS_WIFI_STATE` và `<uses-feature android:name="android.hardware.wifi" android:required="false" />` được gộp tự động từ manifest của thư viện NetInfo.
   - iOS `Podfile.lock`: repo chưa commit `apps/mobile/ios/Podfile.lock` nên không có tệp khóa cần cập nhật (cần chạy `pod install` trên macOS khi build iOS).
5. **Test mới:**
   - `apps/mobile/__tests__/networkStatus.test.ts`
   - `apps/mobile/__tests__/ServiceNotice.test.tsx`

## So sánh với hành vi web (`navigator.onLine`)

- **Web (`apps/host-shell/src/App.tsx`):** khởi tạo từ `navigator.onLine`, nghe `window` `'online'`/`'offline'`. Khi có mạng lại, `packages/state/src/sync.ts` nghe `window` `'online'` để đẩy hàng đợi đồng bộ.
- **App RN (`apps/mobile/src/shell/networkStatus.ts`):** khởi tạo `true`, nghe sự kiện OS qua NetInfo + `refresh()` khi quay lại foreground, không coi `unknown`/`null` là mất mạng, không ping URL bên thứ ba, và kết hợp thêm lỗi gọi Gateway (`reportNetworkOutcome` / `ServiceNotice`) + `syncOffline` để bắt cả trường hợp Wi-Fi còn nối nhưng Gateway không tới được (mà `navigator.onLine` trên web không phát hiện được).

## Tệp đã tạo / sửa

- Sửa: `apps/mobile/src/shell/networkStatus.ts`
- Sửa: `apps/mobile/src/shell/ServiceNotice.tsx`
- Sửa: `apps/mobile/jest.config.js`
- Tạo: `apps/mobile/jest.setup.js`
- Tạo: `apps/mobile/__tests__/networkStatus.test.ts`
- Tạo: `apps/mobile/__tests__/ServiceNotice.test.tsx`
- Tạo: `docs/nhat-ky/viec/2027-01-01-phat-hien-mat-mang-tuc-thoi.md`

## Vì sao không cần phần quản trị (`apps/admin`)

Thay đổi này chỉ đọc sự kiện mạng cục bộ của hệ điều hành để cập nhật băng ngoại tuyến và hook `useOnlineStatus` trong client; không có tính năng, cờ bật/tắt, giới hạn, nội dung hay dữ liệu máy chủ mới nào cần chủ app quản lý.

## Đã kiểm / chưa kiểm

- **Đã kiểm (đọc mã nguồn):**
  - Đã đọc `AGENTS.md`, `QUY-TAC-CHU-DU-AN.md`, `QUY-TAC-MOBILE.md`.
  - Đã đọc mã nguồn `@react-native-community/netinfo` 12.1.6 (`src/index.ts`, `defaultConfiguration.ts`, `internetReachability.ts`, `state.ts`, `nativeInterface.ts`, `nativeModule.ts`, `NativeRNCNetInfo.ts`, `types.ts`, `jest/netinfo-mock.js`, `android/.../ConnectivityReceiver.java`, `NetworkCallbackConnectivityReceiver.java`, `BroadcastReceiverConnectivityReceiver.java`, `NetInfoModule.java`, `NetInfoModuleImpl.java`, `android/build.gradle`, `android/src/main/AndroidManifest.xml`, `ios/RNCNetInfo.mm`, `ios/RNCConnectionStateWatcher.m`, `ios/RNCConnectionState.m`, `react-native-netinfo.podspec`).
  - Đã đọc `apps/host-shell/src/App.tsx` (hành vi `navigator.onLine`), `apps/mobile/src/shell/networkStatus.ts`, `ServiceNotice.tsx`, `profile/ProfileScreen.tsx`, `jest.config.js`, `react-native.config.js`, `android/app/src/main/AndroidManifest.xml`, `android/settings.gradle`, `android/app/build.gradle`, `ios/Podfile`.
- **Chưa kiểm (do môi trường chỉ cho sửa tệp, không chạy lệnh — người điều phối sẽ chạy):**
  - `npx tsc --noEmit -p .` trong `apps/mobile`
  - `npx jest --maxWorkers=2` trong `apps/mobile`
  - Dựng thử Android: `gradlew :app:assembleDebug`
  - Kiểm thử thật bật/tắt máy bay trên thiết bị/máy ảo Android và iOS (lưu ý iOS Simulator có lỗi không gửi sự kiện đổi mạng khi ngắt Wi-Fi máy chủ theo README NetInfo)
  - Chạy `pod install` trên macOS cho iOS

## Ghi chú / việc còn sót có thể làm tiếp

- `apps/mobile/src/sync/syncEngine.ts` chưa nối `onNetworkReconnect` để đẩy hàng đợi đồng bộ ngay khi có mạng lại như web (`window.addEventListener('online', ...)`). Giữ ngoài phạm vi việc này để không đụng tệp đồng bộ lớn.
- `apps/mobile/src/update/start.ts` hiện vẫn truyền `isOnline: () => true` cho update engine (có thể nối `isOnlineNow` ở việc riêng).
