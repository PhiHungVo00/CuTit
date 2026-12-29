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
