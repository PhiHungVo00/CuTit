# Báo lỗi phát giọng đọc ở nút Nghe (M1/M7)

27/12/2026 — Phạm vi: nút Nghe/Nghe chậm trong hội thoại và nhập vai.

- Không đổi vị trí, kiểu nút, tốc độ hay thứ tự nguồn âm thanh. Chỉ khi phát thật sự thất bại, hiện thông báo ngắn Việt/Anh bên dưới hai nút, theo mẫu chủ dự án đã duyệt. Lượt dừng/chuyển sang câu khác không báo lỗi; thử lại xóa thông báo cũ; kết quả trễ của lượt trước không ảnh hưởng lượt mới.
- Dùng bộ chuỗi riêng của tính năng qua `defineMessages`; giữ nguyên tệp i18n dùng chung (có công việc đồng ý dịch vụ đang dang dở), các test cũ và việc #476.
- Kiểm trên bản nguồn riêng: build TypeScript các gói phụ thuộc và `tsc --noEmit` của M1/M7 đều đạt; hai file test nút Nghe cũ/mới đạt 7/7.
- Kiểm tích hợp M1/M7 tập trung một lần: 3/4 file đạt, 34/40 test đạt; 6 test hiện có trong ChatScreen hết thời gian mặc định 5000 ms (không phải kết quả đạt). Không nới timeout, chưa quy lỗi cho bản sửa khi chưa xác minh. CI của PR nháp cần kiểm lại.
- Không gọi TTS thật, không thay nhà cung cấp, dữ liệu âm thanh, cấu hình hay triển khai. PR giữ nháp để rà, không tự gộp.
