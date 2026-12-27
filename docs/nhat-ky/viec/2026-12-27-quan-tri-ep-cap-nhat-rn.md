# Trang quản trị: ép cập nhật cho app React Native

- Làm gì: trang Cài đặt có thêm kênh "App React Native" (build tối thiểu, ghi chú vi/en, hộp xác nhận khi ép) giống kênh APK. Tệp phát hành chưa có `rn` thì kênh hiện "chưa cấu hình" và không cho đặt. `tools/van-hanh/dong-bo-phien-ban.mjs` giữ khóa `rn` cục bộ khi tệp từ xa chưa có.
- Ai viết: agy Gemini Helium (hết hạn mức giữa chừng; Claude chạy nốt kiểm thử, chụp ảnh, viết nhật ký).
- Tệp: `apps/admin/src/settings/`, `apps/admin/src/i18n.tsx`, `apps/gateway/src/services/{admin/runtimeSettings.ts,appVersion/store.ts}`, `packages/contracts/src/api/admin.ts`, `tools/van-hanh/dong-bo-phien-ban.mjs` và test đi kèm.
- Đã kiểm: xem mục kiểm thử của PR; ảnh chụp với Gateway local (PGlite) và tệp phiên bản thử.
- Chưa kiểm: máy chủ thật; chưa deploy.
- Liên quan: #450, #458; cùng sửa vài tệp với việc của #454.
