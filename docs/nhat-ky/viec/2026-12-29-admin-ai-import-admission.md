# 29/12/2026 · Không nhận tệp nhập AI khi chưa có nguồn xử lý thật

- **Mốc kiểm tra:** `311cfb9bcbe11b1c112a5fbe490a6f7f03415504`, đầu PR gộp #515 (đã có các ca tham chiếu trùng mã của #501). Bản vá độc lập, chưa đưa lên kho từ xa hoặc triển khai.
- **Lỗi:** công tắc nhập AI có thể bật dù `contentLlm` chưa được dựng. Cả nhận tệp `.docx/.pdf/.txt` và gửi tệp để chạy lại có thể trả 202, lưu tệp, chiếm lượt nhập AI và ghi audit trước khi worker báo thiếu nguồn.
- **Sửa:** kiểm tra `contentLlm` đang được Gateway dùng, sau kiểm tra công tắc nhưng trước kiểm tra hạn mức nhập AI, lưu tạm nội dung, ghi kho tệp hoặc giao dịch xếp việc. Thiếu nguồn trả `503 ai_unavailable`; tắt công tắc vẫn là `503 ai_import_disabled`. Không thay đổi giao diện, không mở nguồn/provider mới, không gọi AI khi nhận việc. JSON/CSV/XLSX/ZIP và cơ chế khóa, giới hạn, dọn tệp, phân quyền, chống chạy lại hai lần giữ nguyên.
- **Fixture:** test dương của nhập AI và hạn mức chỉ dựng một dependency kiểm thử ở điểm nhận việc; fixture phải lỗi nếu bị gọi để sinh JSON. Worker vẫn dùng dependency riêng của từng test, gồm ca worker cố ý không có nguồn. Không dùng khóa dịch vụ thật, không gọi dịch vụ ngoài và không chấp nhận kết quả AI giả làm dữ liệu học.

## Kiểm chứng

- Tái hiện trên đúng mốc gốc bằng Fastify, PGlite trong bộ nhớ và kho tệp FS tạm: 2/3 ca mới đỏ. Với công tắc bật nhưng không provider, lượt đầu nhận 202, các lượt sau hết quota, xuất hiện tệp/việc/audit; chạy lại nhận 202 và ghi `retryJobId`. Ca dương hiện hữu vẫn xanh.
- Sau sửa: 3/3 ca mới xanh, xác nhận 503 trước khi lưu tệp/việc/audit, không sửa việc gốc khi chạy lại, JSON/CSV vẫn xếp việc, editor không được chạy lại, provider được dựng thì chỉ nhận việc, giới hạn 429 và chạy lại trùng 409 vẫn hoạt động, số lần gọi provider bằng 0.
- Build Gateway và các gói phụ thuộc đã qua. Nhóm hồi quy 49 ca của nhập AI, nhập tệp, việc nền, upload chậm, cấu hình và năng lực provider: toàn bộ 49 ca riêng biệt đều qua khi chạy đối chiếu (lượt đầu 48/49 do cấu hình mặc định kho tệp ở thư mục HOME không ghi được; lượt HOME tạm khắc phục lỗi môi trường nhưng một tiến trình test mới không hoàn tất; chạy tuần tự lại 6/6 ca cốt lõi xanh).
- Nhóm bổ sung 23/23 ca định dạng, ZIP/media review và kiểm thử hợp đồng/transport AI bằng fixture; không dùng model thật. Tổng 72 ca riêng biệt, không bỏ ca kiểm chứng. Chưa chạy CI từ xa, chưa chứng minh nhà cung cấp thực tế có khóa/quota hoạt động.
