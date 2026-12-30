# 29/12/2026 — Gộp thử 5 bản sửa của Dots (#493, #501, #505, #507, #509)

- **Phiên:** Claude (kênh đồ-án-mobile), chủ dự án giao tiếp quản ngày 29/12/2026. Issue #514, PR #515, nhánh `claude/gop-sua-dots-20261229`.
- **Làm gì:** gộp nguyên trạng năm nhánh của Dots lên `main` `71f08a29`, không xung đột, không sửa mã của Dots. Chỉ thêm hai chỗ chụp ảnh để duyệt giao diện: `apps/admin/e2e/admin.spec.ts` (màn Bật/tắt và giới hạn) và `apps/host-shell/e2e/anh-duyet.spec.ts` (màn Phương ngữ, trước và sau khi bấm nghe).

## Từng bản

| PR | Người dùng hoặc quản trị thấy gì khác | Đổi giao diện |
|---|---|---|
| #493 | Nút nghe có nhãn miền ở màn Phương ngữ chỉ phát bản thu đúng miền; thiếu thì báo chưa phát được. Bài học thử bản thu gói chung trước giọng máy | Có |
| #501 | AI nhập tài liệu trả hai mục trùng mã tạm thì bị từ chối, không nối nhầm từ | Không |
| #505 | Rút đồng ý gọi Cu Tít thì phiên đang gọi và phần trích từ dừng theo | Không |
| #507 | Trang quản trị báo 12 nhà cung cấp đã cấu hình hay chưa (trước chỉ có thư và Google) | Có |
| #509 | Quản trị không ép nâng bản APK khi chưa có tệp để tải | Không |

## Cần biết trước khi gộp

- Gộp vào `main` có đổi `apps/` và `packages/` nên CI xanh là tự phát hành web và APK. Gateway thì phải triển khai riêng: chưa triển khai thì #501, #505, #509 chưa có tác dụng trên máy chủ, và màn quản trị ghi "Máy chủ chưa báo" cho 10 mục mới.
- Phương ngữ: gói tiếng chung còn vài chục câu chưa có bản thu (số đo 27/12 ở nhánh `docs/nhat-ky-het-giong-may`: Bắc 5, Trung 40, Nam 14 trên 523 câu, gồm cả câu ngoài từ điển phương ngữ). Từ nào thiếu thì nút nghe báo chưa phát được, trước đây đọc bằng giọng máy. Chưa đếm riêng số từ phương ngữ bị thiếu.
- `POST /v1/live/words` nay đòi đồng ý `live` còn hiệu lực, kể cả khi cuộc gọi đã kết thúc.
- Bài học trên web: câu chưa nằm trong gói đã tải sẽ hỏi gói chung trên mạng rồi mới đọc bằng giọng máy. Mất mạng thì chuyển ngay; mạng rất chậm thì lần nghe đầu có thể trễ, vì lượt tải gói chung không có hạn chờ (`packages/exercises/src/packStorage.ts`). Chưa đo trên máy thật.

## Đã kiểm

- CI lượt 52452851536 trên `7afb4ea6` (đủ 5 bản, nền `71f08a29`): `verify` xanh, gồm core, Gateway trên Postgres, E2E admin, landing, pixel-7, android-nho-320; iOS Simulator và CodeQL xanh.
- `performance` (không chặn) đỏ: phản hồi chạm 300 và 321 ms (trần dưới 300), LCP trang chủ 3928 ms (trần 3800). Lượt 52450521277 trên `main` + chỗ chụp ảnh, chưa có mã của Dots, cũng đỏ với LCP 3922 ms. Máy chạy hai lượt này dựng chậm hơn hẳn lượt xanh cùng ngày. Không nới trần. Đo lại ở lượt sau khi gộp `main` mới.
- Ảnh trước lấy từ lượt 52450521277, ảnh sau từ lượt 52452851536 (nhật ký job E2E admin và E2E pixel-7).
- Sau đó gộp `main` mới (#517, #523, #527, #529) vào nhánh, không xung đột. CI trên `311cfb9b`: `verify` xanh, `performance` cũng xanh.

## Chưa kiểm

- Chưa nghe thử bằng tai trên điện thoại thật. Gateway của E2E không có bản thu nên ảnh Phương ngữ chỉ cho thấy trường hợp thiếu bản thu.
- Chưa triển khai Gateway.

## Đã gộp

- 29/12/2026 14:04 (giờ VN): chủ dự án đồng ý, #515 vào `main` thành `22626760`. #493, #501, #505, #507, #509 tự đóng theo. So với `311cfb9b` đã kiểm, `main` lúc gộp chỉ thêm tài liệu và công cụ dựng báo cáo (#530, #531).

- CI `main` lượt 52469603319 xanh hết. Workflow "Phát hành" lượt 52473197254 xong 14:57: bản **1.0.80** (web, trang quản trị, trang giới thiệu, APK). Bước "Kiểm bản đã đăng" đạt.
- Mở bằng trình duyệt sau khi đăng: `ban-dang-chay.txt` là `22626760`, `app-versions.json` và trang tải APK ghi 1.0.80, màn Phương ngữ có dòng chữ mới, bấm "Nam · heo" không báo thiếu bản thu.

## Còn lại và bước tiếp

- Chưa cập nhật Gateway, cần chủ dự án đồng ý riêng. Tới khi đó #501, #505, #509 chưa có tác dụng trên máy chủ và trang quản trị ghi "Máy chủ chưa báo" ở 10 dòng mới (theo mã, chưa đăng nhập trang thật để xem).
- Chưa nghe bằng tai trên điện thoại thật. Chưa đếm từ phương ngữ nào còn thiếu bản thu; cách kiểm: so `packages/content/src/data/dialects.json` với gói `audio/packs/chung-<miền>.json` của Gateway.
