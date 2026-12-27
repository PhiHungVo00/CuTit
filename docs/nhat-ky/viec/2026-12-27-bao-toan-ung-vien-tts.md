# Bảo toàn ứng viên TTS khi tiếp quản (#439)

27/12/2026 — Phạm vi: công cụ tạo/duyệt âm thanh, không đổi giao diện app hay dữ liệu đã phát hành.

- Trước đây khóa ứng viên `cand-v1` chỉ dựa vào câu, giọng, miền, số thứ tự: cùng câu xuất hiện ở gói chung và gói bài học có thể ghi đè hoặc xóa nhầm WAV.
- Ứng viên mới `cand-v2` bổ sung gói và SHA-256 nội dung WAV. Chỉ xóa ứng viên v2 chứng minh được thuộc chính gói/câu/miền. Ứng viên cũ thiếu bằng chứng giữ lại (cả WAV và metadata), không tự di chuyển hay xóa; công cụ không cho áp dụng dựa trên khóa cũ. Phục hồi v1 cần kiểm lại bytes và lựa chọn riêng, không nới luật nghe.
- Tệp chọn chỉ được áp dụng khi câu vẫn bị loại, khóa v2 thuộc đúng gói và WAV khớp SHA-256 đã ghi. Không ghi đè câu đã đạt bằng tệp chọn cũ. Trang chọn chỉ liệt kê ứng viên xác minh được cấu trúc khóa.
- Thêm ca kiểm: hai gói cùng câu, chọn nhầm gói, WAV bị thay đổi, phát lại lựa chọn cũ, giữ tệp/metadata v1. Kiểm thực hiện qua CI ở đúng đầu PR; không tuyên bố đã nghe âm thanh thật hoặc triển khai.

Không đổi ngưỡng kiểm giọng/âm tiết, không áp dụng tệp chọn thật và không phát hành.

- Kiểm thêm tên gói/miền hợp lệ trước khi mở tệp; CLI chỉ nhận gói đã biết hoặc `all`. Tệp chọn sai kiểu bị báo lỗi, không ghi state/manifest khi không có lựa chọn hợp lệ.
