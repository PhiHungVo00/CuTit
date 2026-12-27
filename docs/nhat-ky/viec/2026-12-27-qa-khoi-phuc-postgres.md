# 27/12/2026 — CI diễn tập khôi phục PostgreSQL 16

- Người thực hiện: Dot — runtime security verification (việc #472; chủ dự án duyệt phạm vi QA riêng, không sửa script #445).
- Mục tiêu: kiểm lệnh backup/restore thật và khả năng mở lại dữ liệu mẫu bằng Gateway, không đụng máy chủ hoặc bản sao lưu thật. Job tách riêng, chỉ kích hoạt khi PR/main chạm quy trình backup/restore hay migration, hoặc chạy thủ công.
- Thay đổi: `.github/workflows/restore-smoke-postgres.yml`. Giữ nguyên CI chính và mã `apps/gateway/scripts/restore-smoke.mjs`; dùng nguyên bộ kiểm độc lập sẵn có, runner Ubuntu 24.04 miễn phí và đường dẫn PostgreSQL 16 cố định của ảnh chính thức; kiểm major trước chạy, môi trường trống, quyền contents: read, action ghim SHA đúng các bản đã dùng ở CI PostgreSQL thành công [52102003695](https://github.com/PhiHungVo00/CuTit/actions/runs/52102003695), không secret hay artifact. Tự dọn thư mục mock khi kết thúc/lỗi.
- Đã kiểm ở cloud: 12/12 ca unit backup/mock Azure đạt; diễn tập **PGlite dev** trên dữ liệu giả đạt: đối chiếu SHA-256 1.333 tệp DB và WAV im lặng; mở bản khôi phục độc lập, session refresh, 6 sự kiện phát lại trùng, consent đã rút vẫn vắng, tiến độ/SRS/XP 18→19→19 đúng, nguồn không đổi, đã dọn dữ liệu. Kết quả PGlite không thay thế `pg_dump`/`pg_restore` của PostgreSQL 16.
- Chưa kiểm: lần diễn tập PostgreSQL 16 của workflow này chưa chạy tại thời điểm tạo PR; cloud đang không có các binary PG16 cần thiết. Kết quả phải đối chiếu log job thật; không khẳng định backup Azure/máy chủ thật đã khôi phục hay RTO/RPO thật. Không triển khai/gộp main trong việc này.
- Tham chiếu: [ảnh chính thức Ubuntu 24.04 của GitHub-hosted runners](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md); `docs/van-hanh/BACKUP.md` và smoke test hiện có.

**Trạng thái:** đang xác minh CI thử dữ liệu giả.
