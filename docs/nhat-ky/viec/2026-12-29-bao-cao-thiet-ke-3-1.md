# 29/12/2026 · Báo cáo thiết kế kỹ thuật 3.1

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/bao-cao-3-1-20261229`, nối tiếp #337.
- **Vì sao:** bản 3.0 viết theo mã ngày 23/12. Tới 29/12 đã lệch 5 con số và nhiều câu.
- **Đã sửa (khớp `main@c7cffa6b`):**
  - Số liệu: 70 bảng, 33 migration, 15 tệp route còn truy vấn thẳng, 10 chương, trần JS 73,4 kB.
  - Phiên bản thư viện: React Router 7, Vite 6, Fastify 5, Zod 4.
  - Mục 5.5 đến 5.7: thêm hai thẻ bấm được (`quick_replies`, `quiz_choice`), Hình 5 mới, vẽ lại Hình 3.
  - Không còn câu trả lời mẫu khi thiếu AI. Có CSP, Sentry, `/healthz/db`, canh sập, đo tải trên máy phát triển, tải dữ liệu cá nhân.
  - Ghi rõ app React Native đang làm ở #413, chưa có trên main nên báo cáo không mô tả.
- **Đã kiểm:** `kiem_bao_cao.py` đạt; xuất PDF 22 trang và xem lại các trang đã đổi.
- **Chưa kiểm / lưu ý:**
  - Hình 1, 2, 4 là ảnh ngày 23/12. Hình 4 có nhãn "Trả lời mẫu", đã chú thích.
  - Hình 3 (`so-do-the-ai.png`) được sửa thẳng trên ảnh vì máy phiên này không có trình duyệt. Nguồn HTML đã sửa cùng nội dung, lần sau chạy `ve.cjs` sẽ ra lại hình.
  - Bìa chưa có tên và mã số sinh viên. Đây là báo cáo thiết kế của kho mã, khác với báo cáo môn SE405 của nhóm.
  - Đã bỏ dòng "API còn trả dữ liệu mẫu" ở Mục 16 vì #529 đã gộp. Gộp #413 thì sửa Mục 4.3.
- **Còn lại:** chủ dự án đọc và duyệt.
