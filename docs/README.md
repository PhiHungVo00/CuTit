# 📚 Bản đồ tài liệu

> **Dự án:** Học Tiếng Việt Cùng Bé Cu Tít (Agentic Vietnamese Learning)
> **Môn học:** Chuyên đề Mobile & Pervasive Computing (SE405.R11 - UIT)

## 1. Tài liệu chính thức

| Tệp | Chứa gì | Khi nào đọc |
|---|---|---|
| **`Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx`** | Đặc tả kiến trúc chuẩn (Master TDD). Viết từ đầu dự án; các chỗ lệch có chủ đích ghi ở `AGENTS.md` mục 1 | Cần hiểu thiết kế gốc |
| **`KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`** | Kế hoạch phát triển tổng và các quyết định | Cần biết sẽ làm gì, vì sao |
| **`NHAT_KY_CHUYEN_DOI_MOBILE.md`** | Nhật ký từng việc: làm gì, đã kiểm thế nào, chưa kiểm gì | Trước khi làm tiếp bất cứ việc gì |
| `QUY-TRINH-VIBE-CODING.md` | Quy trình 10 giai đoạn | Trước khi bắt đầu tính năng |
| `02_Bao_cao_ky_thuat_TDD_UIT.pdf` | Đề bài báo cáo kỹ thuật gốc của đồ án | Đối chiếu yêu cầu môn học |

## 2. Các tệp khác ở gốc `docs/`

| Tệp | Chứa gì |
|---|---|
| `diagram_architecture_gof.png` | Sơ đồ kiến trúc 3 tầng và các mẫu GoF (vẽ đầu dự án) |
| `interactive_architecture.html` | Trang mô phỏng tương tác (F0, SM-2, Voice Turn, GoF), mở bằng trình duyệt |
| `BAO_CAO_AUDIT_MOBILE.md` | Báo cáo rà soát mobile ban đầu (34 phát hiện) |

## 3. Thư mục con

| Thư mục | Chứa gì | Khi nào đọc |
|---|---|---|
| `superpowers/` | `specs/` (thiết kế) và `plans/` (kế hoạch) của từng tính năng; `anh-ui-token/` ảnh chụp | Làm hoặc sửa một tính năng |
| `thiet-ke/` | Đề xuất thiết kế, bản phác, âm thanh nguồn, ảnh kiểm thử; xem [mục lục](thiet-ke/README.md) | Việc giao diện, âm thanh, triển khai |
| `van-hanh/` | Sao lưu, phát hành, ký APK, FCM, TURN, sự cố lộ dữ liệu | Vận hành, phát hành |
| `phap-ly/` | Đánh giá tác động, Data Safety, báo cáo và khóa chat | Đụng dữ liệu người dùng |
| `nhat-ky/` | Nhật ký theo giai đoạn (GD0–GD4c…) và các đợt rà | Tra lịch sử một giai đoạn |
| `slide-tinh-nang/` | Bộ slide tính năng, ảnh màn hình và script chụp | Làm slide, báo cáo |
| `d9-tts-mau/` | Âm mẫu so sánh giọng đọc theo miền (có script dùng tới) | Việc giọng đọc |
| `scripts/` | Kịch bản Python sinh tệp Word TDD và sơ đồ kiến trúc (đợt đầu) | Hiếm khi |
| `archive/` | Bản thảo cũ trước khi gộp vào TDD | Chỉ khi cần tra lịch sử |
