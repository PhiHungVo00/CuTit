# Gộp 4 nhánh đồng bộ RN vào nhánh `claude/project-thread-3b1b7e-gop`

- **Ngày:** 2026-12-30
- **Nhánh:** `claude/project-thread-3b1b7e-gop` (từ `origin/main` sau PR #611)
- **Các nhánh đã gộp (theo thứ tự):**
  1. `claude/project-thread-3b1b7e-db-hoso` (`e1369842`)
  2. `claude/project-thread-3b1b7e-db-banbe` (`444477ff`)
  3. `claude/project-thread-3b1b7e-db-hoc` (`232fd9fa`)
  4. `claude/project-thread-3b1b7e-db-chat` (`3c2c8c3b`)

## Xung đột và cách giải

1. **`db-hoso` — `apps/mobile/src/more/SettingsPages.tsx`:**
   - Giữ import `BlockedUsersPage` (PR #611) cùng `SyncLine`, `getLearningState`, `resolveFriendActivityFlags` (`db-hoso`).
   - Trong `PrivacySettingsPage`: giữ `liveConsentAsked`/`liveVideoConsentAsked` và `showDiligenceScoringNote` (`db-hoso`) cùng state/effect `hasAccount` (PR #611).
2. **`db-banbe` — 4 tệp:**
   - `apps/mobile/src/more/SettingsPages.tsx`: gộp dòng import trùng từ `../friends/featureFlags`, bỏ biến `showDiligenceScoringNote` thừa (đã thay bằng `showDiligenceNote`), giữ `showEventSharing` bọc nút `privacy-what-others-see` và `showDiligenceNote` (`db-banbe`) cùng nút `hasAccount && privacy-blocked` (PR #611).
   - `apps/mobile/src/notifications/NotificationsScreen.tsx`: giữ nhánh `catch` dự phòng `dd/mm` / `mm/dd` khi thiếu `Intl.DateTimeFormat` (`HEAD`).
   - `apps/mobile/src/notifications/inbox.ts`: kết hợp điều kiện `allOffline` (`db-banbe`) và ném lại đúng đối tượng lỗi gốc `offlineErr` (`HEAD`) để giữ `GatewayRequestError` và `.kind`.
   - `apps/mobile/src/notifications/useInbox.ts`: giữ kiểm tra `isOnlineNow()`/`setOnlineStatus` (`HEAD`) và kiểm tra cả `failureKind === 'offline' || 'timeout'` lẫn `GatewayRequestError` (`db-banbe`).
3. **`db-hoc`:** không xung đột.
4. **`db-chat` — `apps/mobile/src/more/CameraStudyPage.tsx`:**
   - Giữ `cameraError` / `formatError` của `db-chat` vì đã bao trùm toàn bộ trường hợp lỗi `vision_disabled`, `camera-permission` và `describeGatewayError` từ `db-hoc`.

## Sửa sau kiểm thử

- `apps/mobile/__tests__/blockedEntry.test.tsx`: bổ sung mock tối thiểu cho các import mới của `SettingsPages.tsx` (`SyncLine`, `learningStore`, `featureFlags`, `friendsApi`, `SocialRoutes`), không đổi hay nới lỏng assertion.

## Kết quả kiểm trong `apps/mobile`

- `npm ci`: đạt (exit 0).
- `npx tsc --noEmit -p .`: đạt (exit 0) trước và sau khi sửa test.
- `npx jest --maxWorkers=2`: lượt đầu 73/74 suite đạt (788 passed, 5 skipped), lỗi 1 suite `blockedEntry.test.tsx` do thiếu mock `AsyncStorage`/import mới; sau khi bổ sung mock, chạy lại `blockedEntry.test.tsx` đạt 3/3 (không chạy lại toàn bộ 74 suite).
- `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output %TEMP%\rn-gop.bundle`: đạt (Rspack 1.7.12, `index.bundle` 3.68 MiB, 28.50s).
- `android\gradlew.bat :app:assembleDebug -PgatewayUrl=http://10.0.2.2:4030`: đạt (`BUILD SUCCESSFUL in 4m 41s`).
- Chưa push, chưa chạy máy ảo.
