# 2026-12-30: README ở gốc repo đúng với hiện trạng (issue #624)

**Người làm:** phiên Claude "Sửa readme trên GitHub và viết readme để nộp". Chỉ sửa tài liệu, không đổi mã.

## Đã làm
- `README.md`: thêm bảng các phần đang chạy và địa chỉ; thêm app React Native vào cây thư mục, điều kiện cài và cách dựng APK; thêm cách chạy trang quản trị trên máy, mục Kiểm thử, các thư mục `tools/`, `deploy/`, `docs/van-hanh/` còn thiếu.
- Sửa chỗ đã cũ: số ứng dụng 12 thành 13, mô tả trang quản trị, mô tả nút tải APK, ba khóa bắt buộc ở production.
- Bảng phân công M1–M5 và các phần còn đúng giữ nguyên.

## Đã kiểm
- Đối chiếu với mã ở `ff4e9377`: `package.json`, `pnpm-workspace.yaml`, `apps/gateway/src/config.ts`, `apps/mobile/android/build.gradle`, `apps/mobile/scripts/smoke-gateway.mjs`, workflow `mobile-rn-apk.yml` và `phat-hanh.yml`.
- becutit.me, trang tải APK, app.becutit.me và admin.becutit.me tải được trang ngày 30/12. Mọi liên kết nội bộ trong README trỏ tới tệp có thật.

## Chưa kiểm
- Chưa chạy lại các lệnh cài đặt trên máy sạch. Lệnh dựng app React Native lấy theo workflow CI.

## Còn cũ, chưa sửa ở việc này
- `AGENTS.md` mục 1 và `docs/van-hanh/QUAN-TRI-DANG-NHAP.md` mục 4 còn ghi trang quản trị chỉ chạy trên máy cá nhân.
- `apps/mobile/README.md` còn gọi app React Native là bản làm thử và thiếu bước dựng gói dùng chung cho Android. Chưa sửa vì PR đụng `apps/mobile/**` sẽ kéo theo các lượt máy ảo Android và iOS khi hàng chờ CI đang đông.
