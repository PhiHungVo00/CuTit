# Mức âm lượng micro thời gian thực trên React Native

- **Ngày:** 2026-12-30
- **Phiên / người thực hiện:** Antigravity (Gemini Helium High), nhánh `claude/project-thread-3b1b7e-c-mic`
- **Phạm vi:** chỉ `apps/mobile` và tệp nhật ký này. Không sửa web, `packages/`, gateway, `App.tsx`, `package.json`/lock, `ProfileScreen.tsx`, `SocialChat.tsx`.

## Đã làm

1. **Android (`apps/mobile/android/app/src/main/java/vn/edu/uit/becutit/rn/record/PcmRecordModule.kt`):**
   - Thêm `addListener(eventName)` / `removeListeners(count)` đếm bằng `AtomicInteger` (`listenerCount`) và cờ `@Volatile invalidated` đặt trong `invalidate()`.
   - Trong vòng đọc PCM (`capture`), sau khi ghi xong dữ liệu WAV và kiểm tra `endpointReason`, nếu có listener thì tích lũy bình phương mẫu và phát sự kiện `pcmRecordLevel` (`{ rms }`, clamp `[0, 1]`) giãn tối thiểu `60 ms` (`LEVEL_INTERVAL_MS = 60L`).
   - Không đổi bytes/header WAV; bọc phát sự kiện trong `runCatching` và kiểm tra `!invalidated && context.hasActiveReactInstance()`.
   - Áp dụng cho cả `start()` và `startWithSpeechEnd()`.

2. **iOS (`apps/mobile/ios/BeCuTit/CuTitRecord.m`):**
   - Kế thừa `RCTEventEmitter` (đối chiếu header RN 0.88.2 `RCTEventEmitter.h`/`RCTEventEmitter.m`), thêm `+requiresMainQueueSetup` (`YES`), `-supportedEvents` (`@[@"pcmRecordLevel"]`), `-startObserving`, `-stopObserving`, gọi `[super invalidate]` ở cuối `-invalidate` (`NS_REQUIRES_SUPER`).
   - Không override `addListener:`/`removeListeners:` hay synthesize `callableJSModules`.
   - Bật `meteringEnabled = YES` cho cả thu thường lẫn thu có tự dừng; timer chạy `0.04s` khi `speechEnd` (giữ nguyên nhịp endpoint cũ) và `0.06s` khi thu thường (chỉ gọi `updateMeters` khi có listener và đến kỳ `>= 60 ms`).
   - Đổi dBFS sang RMS tuyến tính bằng `CuTitDbToRms(rawDb)` (`rawDb <= -90` hoặc không hữu hạn → `0.0`, ngược lại `pow(10.0, MIN(0.0, rawDb) / 20.0)`), phát `pcmRecordLevel` (`{ rms }`).
   - Vô hiệu `_speechTimer` trong `stop:`, `finish:` và `invalidate`; chặn callback quyền ghi âm sau khi `_invalidated`.

3. **JS (`apps/mobile/src/record/useRecordLevel.ts`):**
   - Thêm `rmsToLevel(rms)` (cùng công thức web và `useCallVoice`: `Math.min(1, Math.max(0, rms * 6))`, bỏ qua giá trị không phải số hữu hạn) và hook `useRecordLevel(recording)`.
   - Chỉ đăng ký `NativeEventEmitter(NativeModules.CuTitRecord)` khi `recording === true` và có đủ `addListener` + `removeListeners`; gỡ listener và đặt về `0` khi dừng/unmount.
   - Không sửa `useCallVoice.ts` hay `CallView.tsx` vì `useCallVoice` đã nghe `pcmRecordLevel` và `CallView` đã vẽ sóng âm + vòng từ `level`.

4. **Giao diện khớp web:**
   - `apps/mobile/src/lesson/ExerciseViews.tsx` (`ToneExerciseView`, `SpeakQuestion`, `MicBox`): thêm vòng mức âm `position: absolute`, `borderWidth: 4`, `borderColor: theme.colors.danger` (khớp `.cu .mic-ring` trong `cu-learn.css`), `transform: [{ scale: 1 + level * 0.35 }]`, `opacity: 0.35 + level * 0.5`.
   - `apps/mobile/src/more/ToneLabSubScreen.tsx` (`/phat-am`): thêm vòng mức âm `position: absolute`, `borderWidth: 3`, `borderColor: theme.colors.danger`, `borderRadius: 38` (khớp `.cu .mic i` trong `cu-know.css`), cùng công thức scale/opacity.

5. **Test (`apps/mobile/__tests__/recordLevel.test.tsx`):**
   - Kiểm `rmsToLevel`, `useRecordLevel` (subscribe/cleanup/thiếu emitter/giá trị không hợp lệ), vòng mức âm ở `ToneExerciseView`, `SpeakExerciseView`, `ToneLabSubScreen`, và `useCallVoice` nhận `pcmRecordLevel` + reset khi cancel.

## Đã kiểm

- `cd apps/mobile && npm ci`: đạt (mã thoát 0, 2m46s).
- `cd apps/mobile && npx tsc --noEmit -p .`: đạt (mã thoát 0, 52s).
- Lần chạy jest đầu bị `ENOSPC` khi ghi `%TEMP%\jest` (ổ C còn 0 GB); xóa cache `%TEMP%\jest` (452,1 MB) rồi chạy lại (ổ C còn ~12,4 GB).
- `cd apps/mobile && npx jest --maxWorkers=2`: đạt — `Test Suites: 76 passed, 76 total`, `Tests: 5 skipped, 812 passed, 817 total` (164,5s; gồm `PASS __tests__/recordLevel.test.tsx`).
- `cd apps/mobile && npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output "$env:TEMP\cutit-rn-mic-android.bundle" --assets-dest "$env:TEMP\cutit-rn-mic-assets"`: đạt (Rspack compile xong trong 76,33s).
- `cd apps/mobile/android && .\gradlew.bat :app:assembleDebug --no-daemon`: đạt (`BUILD SUCCESSFUL in 6m 13s`, 167 actionable tasks).

## Chưa kiểm được

- Chưa dựng iOS (`CuTitRecord.m`) trên máy Windows này — cần CI macOS dựng và kiểm.
- Chưa chạy máy ảo/adb/thiết bị thật để đo hiệu ứng vòng mức âm và sóng âm thực tế.
- Chưa chạy test thiết bị thật cho WAV sau thay đổi (chỉ kiểm code giữ nguyên thứ tự/bytes ghi WAV và build Android đạt).
