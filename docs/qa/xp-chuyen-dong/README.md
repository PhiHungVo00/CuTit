# XP và chuyển động trên màn Học

Ảnh chụp bản build Cu Tít bằng Chromium, khung **360 × 780 px**, hồ sơ kiểm thử riêng. Bài “Xin chào!” thực sự ghi **+11 XP**; bộ đếm tăng **41 → 52 XP** (ảnh giữa nhịp hiện 47). Không cấp XP khi từng câu chưa chốt bài, không dùng XP xác minh.

- [Số XP ở màn kết thúc bài](1-xp-cua-bai-360.webp)
- [Bộ đếm giữa nhịp trên màn Học](2-bo-dem-tren-lo-trinh-360.webp)
- [Mở bảng Thêm](3-bang-them-360.webp)
- [Mở bảng Sổ xưng hô](4-so-xung-ho-360.webp)

Ca e2e: `apps/host-shell/e2e/xp-motion.spec.ts`. Kiểm điểm lưu thật, tải lại không phát lại, chuyển động của bảng và focus quay về đúng nút; thử cả cài đặt giảm chuyển động của máy lẫn của app. Dùng cùng các ngưỡng `.size-limit.cjs`, không có thư viện mới. Chưa thử trên thiết bị vật lý.
