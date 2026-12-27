# 2026-12-27 — Gateway hỗ trợ kênh `rn` (ép cập nhật app React Native)

- **Issue:** #450
- **Phiên agent:** Antigravity (Gemini Helium High)
- **Mục tiêu:** Cho phép Gateway nhận kênh `rn` của app React Native Android (`vn.edu.uit.becutit.rn`, header `x-app-channel: rn` và `x-app-build`) với hành vi giống kênh `apk` (cả `GET /v1/app/version`, `updateGate` 426, WebSocket `buildAllowed`, và `apkFile`/`downloadUrl`). Không đổi giao diện web, không đổi `apps/admin`, không migration DB.

## Thay đổi

Tách schema riêng cho Gateway để giữ nguyên `AppChannelSchema` (`web | play | apk`) cho `apps/admin` và `apps/host-shell`:

- [appVersion.ts](file:///C:/D/github/CuTit-rn-gw/packages/contracts/src/api/appVersion.ts): thêm `GatewayAppChannelSchema`, `GatewayAppVersionQuerySchema`, `GatewayAppVersionResponseSchema`, `GatewayAppUpdateRequiredErrorSchema`, `GatewayAppVersionsConfigSchema` (`rn` là optional).
- [store.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/services/appVersion/store.ts): đọc `GatewayAppVersionsConfigSchema`, kiểm host `APK_DOWNLOAD_HOSTS` cho cả `apk.apkFile` và `rn.apkFile`, export `EMPTY_CHANNEL`, giữ `buildAppVersionsAdmin` chỉ xuất `web`/`play`/`apk`.
- [appVersion.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/routes/appVersion.ts): dùng `GatewayAppVersionQuerySchema`/`GatewayAppVersionResponseSchema`, fallback `EMPTY_CHANNEL` khi thiếu `rn`, trả `apkFile` và `downloadUrl` cho cả `apk` và `rn`.
- [updateGate.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/services/appVersion/updateGate.ts): dùng `GatewayAppChannelSchema`; nếu `rn` chưa có trong cấu hình thì cho qua (không chặn ai).
- [ws.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/routes/ws.ts), [RealtimeHub.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/services/realtime/RealtimeHub.ts), [auth.ts](file:///C:/D/github/CuTit-rn-gw/apps/gateway/src/services/realtime/auth.ts): nhận `?channel=rn`, `buildAllowed` trả `true` khi `rn` chưa cấu hình và chỉ xét các kênh có trong tệp khi client không gửi `?channel`.
- Test: [app-version.test.mjs (contracts)](file:///C:/D/github/CuTit-rn-gw/packages/contracts/test/app-version.test.mjs), [app-version.test.mjs (gateway)](file:///C:/D/github/CuTit-rn-gw/apps/gateway/test/app-version.test.mjs), [ws-auth.test.mjs](file:///C:/D/github/CuTit-rn-gw/apps/gateway/test/ws-auth.test.mjs).

## Cách chủ app bật ép cập nhật cho kênh `rn`

Tệp `app-versions.json` cũ (chỉ có `web`, `play`, `apk`) vẫn hợp lệ và không chặn người dùng `rn`. Khi cần nhắc hoặc ép cập nhật app React Native, thêm khóa `"rn"` vào tệp mà Gateway đọc (`APP_VERSIONS_FILE`, mặc định `apps/gateway/config/app-versions.json` hoặc `/var/lib/becutit/app-versions.json` trên máy chủ):

```json
{
  "web": { "latestBuild": 0, "latestVersion": "0.0.0", "minBuild": 0, "minBuildEnforceAt": null, "notes": null, "downloadUrl": null, "apkFile": null },
  "play": { "latestBuild": 0, "latestVersion": "0.0.0", "minBuild": 0, "minBuildEnforceAt": null, "notes": null, "downloadUrl": null, "apkFile": null },
  "apk": { "latestBuild": 0, "latestVersion": "0.0.0", "minBuild": 0, "minBuildEnforceAt": null, "notes": null, "downloadUrl": null, "apkFile": null },
  "rn": {
    "latestBuild": 1002000,
    "latestVersion": "1.2.0",
    "minBuild": 1001000,
    "minBuildEnforceAt": "2027-01-05T00:00:00+07:00",
    "notes": { "vi": "Cập nhật để sửa lỗi.", "en": "Update for bug fixes." },
    "downloadUrl": "https://becutit.me/tai",
    "apkFile": {
      "url": "https://becutit.me/apk/becutit-rn-1.2.0.apk",
      "sha256": "<64-ky-tu-hex-thuong>",
      "sizeBytes": 12345678
    }
  }
}
```

- `minBuild <= latestBuild`; `minBuildEnforceAt` là ISO 8601 có múi giờ để ân hạn, hoặc `null` để chặn 426 / đóng WS 4426 ngay (chỉ dùng cho sự cố khẩn).
- Nếu có `apkFile`, host của `apkFile.url` bắt buộc phải nằm trong biến môi trường `APK_DOWNLOAD_HOSTS` của Gateway (tương tự kênh `apk`). Nếu không dùng tự tải APK thì đặt `"apkFile": null`.
- `apps/gateway` tự đọc lại tệp sau `APP_VERSIONS_TTL_MS` (mặc định 60 giây); nếu sửa sai cú pháp/schema/host thì Gateway giữ cấu hình tốt gần nhất và ghi log lỗi.
- **Lưu ý vận hành:** Script đồng bộ `tools/van-hanh/dong-bo-phien-ban.mjs` hiện chỉ kiểm 3 kênh `web`/`play`/`apk` và ghi đè tệp đích khi tệp `app-versions.json` từ xa thay đổi. Nếu chủ app sửa tay khóa `"rn"` trên `/var/lib/becutit/app-versions.json` mà tệp từ xa không có `"rn"`, lần đồng bộ tiếp theo có thay đổi có thể ghi đè mất khóa `"rn"`. Cần đưa `"rn"` vào tệp nguồn từ xa hoặc cập nhật script đồng bộ ở một việc riêng nếu triển khai tự động.
- Giao diện `apps/admin` hiện chưa có form chỉnh `minBuild`/`notes` riêng cho `rn` (theo yêu cầu không sửa `apps/admin` trong việc này).

## Kiểm tra

- `pnpm build` (turbo, 22 packages): **đạt** (mã thoát 0).
- `node --test packages/contracts/test/app-version.test.mjs apps/gateway/test/app-version.test.mjs apps/gateway/test/ws-auth.test.mjs apps/gateway/test/admin-settings.test.mjs`: **53/53 pass, 0 fail** (40.46s).
- `pnpm lint:boundaries`: **đạt** (`no dependency violations found`, 1582 modules, 4218 dependencies cruised).
- Chưa chạy: toàn bộ test monorepo / e2e web, chưa sửa `apps/admin`, chưa sửa `tools/van-hanh/dong-bo-phien-ban.mjs`, chưa commit/push.
