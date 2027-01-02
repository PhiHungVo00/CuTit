# Sửa smoke gọi thoại đỏ sau màn gọi mới (#654)

- Triệu chứng: job android-smoke của PR 655, RTP hai chiều đạt nhưng báo "Không chụp đủ ảnh cuộc gọi".
- Nguyên nhân (tái hiện trên điện thoại thật): màn gọi mới có đồng hồ đổi mỗi giây, nên `uiautomator dump` không đợi được màn hình đứng yên khi đang gọi. Dump lại được ngay khi cuộc gọi kết thúc.
- Sửa: chỉ đổi `apps/mobile/scripts/call-smoke.mjs`. Kiểm cửa sổ đang hiện thuộc app, tìm nút đỏ trong ảnh chụp, bấm vào rồi đòi màn "đã kết thúc". Vẫn đo RTP hai chiều và cần đủ hai ảnh.
- Đã kiểm: `node --check`; hàm tìm nút chạy đúng trên ảnh màn gọi chụp từ điện thoại. Chưa chạy cả script trên máy (cần Linux và giả lập), chờ CI.
