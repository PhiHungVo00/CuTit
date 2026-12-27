# 27/12/2026 — Kiểm tra đồng ý STT tại Gateway

- Người thực hiện: Dot — QA bảo mật (việc #473).
- Phạm vi: `apps/gateway/src/routes/speech.ts`, `apps/gateway/test/stt-transcribe.test.mjs`. Nhánh riêng từ main `d2c7a907`; không sửa bản làm dở của phiên khác, không đổi UI, migration, nhà cung cấp hay cấu hình triển khai.
- Thay đổi: khi chọn chuỗi STT v4, ngoài phiên bản do app gửi, Gateway đối chiếu bản ghi đồng ý giọng nói phiên bản 4 của chính tài khoản đã xác thực. Giữ chuỗi STT cũ hoặc mock khi điều kiện v4 chưa đáp ứng để app cũ và quá trình đồng bộ local-first vẫn hoạt động; không tạo đồng ý tự động.
- Đã kiểm trên bản sao cloud chỉ dùng dữ liệu giả, mã nền có hai blob giống main hiện tại: build TypeScript Gateway thành công; 14/14 test STT đạt (kiểm hai endpoint, đồng ý chưa lưu/cũ/đã rút, sai tài khoản/mục đích, dữ liệu sai, phát lại và cấu hình không có chuỗi mới/cũ); 16/16 test đồng bộ và migration quyền đồng ý client đạt. Test hồi quy trước bản vá thất bại đúng điều kiện đã đặt. Không gọi nhà cung cấp thật.
- Giới hạn: đây chỉ là hàng rào cho chuỗi v4 hiện có, **không** phải xác nhận toàn bộ luồng đồng ý đã được thực thi server-side; chuỗi cũ vẫn giữ hành vi tương thích. Đồng bộ liên thiết bị, chặn yêu cầu offline cũ sau khi rút quyền và kiểm tra quyền ngay trước gửi tới nhà cung cấp cần kế hoạch/version mới, cơ chế lưu dấu rút quyền và duyệt riêng. Không mở rộng phạm vi này hoặc bật nhà cung cấp mới.
- Chưa kiểm: CI của PR này, thử thiết bị hoặc nhà cung cấp thật; chưa triển khai, chưa gộp main.

**Trạng thái:** PR nháp, chờ CI và duyệt.
