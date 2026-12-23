# 📚 Bản đồ tài liệu

> **Dự án:** Học Tiếng Việt Cùng Bé Cu Tít (Agentic Vietnamese Learning)
> **Môn học:** Chuyên đề Mobile & Pervasive Computing (SE405.R11 - UIT)

## 1. Tài liệu chính thức

| Tệp | Chứa gì | Khi nào đọc |
|---|---|---|
| **`bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx`** | Báo cáo thiết kế kỹ thuật 3.0, khớp với mã ngày 23/12/2026; giới hạn hiện tại ở Mục 16 | Cần hiểu kiến trúc, nộp bài |
| **`BAN-GIAO-CODEX.md`** | Bàn giao 05/12: cách chạy, luật phải giữ, việc còn tồn và chưa kiểm | Người hoặc agent mới nhận dự án |
| **`KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`** | Kế hoạch phát triển tổng và các quyết định | Cần biết sẽ làm gì, vì sao |
| **`NHAT_KY_CHUYEN_DOI_MOBILE.md`** | Nhật ký từng việc: làm gì, đã kiểm thế nào, chưa kiểm gì | Trước khi làm tiếp bất cứ việc gì |
| `QUY-TRINH-VIBE-CODING.md` | Quy trình 10 giai đoạn | Trước khi bắt đầu tính năng |

## 2. Bộ báo cáo `bao-cao/`

| Tệp | Chứa gì |
|---|---|
| `Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx` | Master TDD (Word) |
| `02_Bao_cao_ky_thuat_TDD_UIT.pdf` | Đề bài báo cáo kỹ thuật gốc của đồ án |
| `so-do-kien-truc.png`, `so-do-the-ai.png` | Sơ đồ kiến trúc và đường đi của một thẻ AI (nguồn ở `tools/tai-lieu-tdd/so-do/`) |
| `anh/` | Ảnh màn hình thật dùng trong báo cáo |
| `interactive_architecture.html` | Trang mô phỏng đợt đầu dự án (F0, SM-2, Voice Turn). Phần kiến trúc và mẫu GoF đã lỗi thời |

## 3. Thư mục con

| Thư mục | Chứa gì | Khi nào đọc |
|---|---|---|
| `bao-cao/` | Bộ báo cáo ở mục 2 | Nộp bài, đối chiếu yêu cầu môn học |
| `superpowers/` | `specs/` (thiết kế) và `plans/` (kế hoạch) của từng tính năng; `anh-ui-token/` ảnh chụp | Làm hoặc sửa một tính năng |
| `thiet-ke/` | Đề xuất thiết kế, bản phác, âm thanh nguồn, báo cáo soi giao diện; xem [mục lục](thiet-ke/README.md) | Việc giao diện, âm thanh, triển khai |
| `bang-chung/` | Ảnh chụp kiểm thử theo đợt và [bảng đối chiếu đường cũ → mới](bang-chung/README.md) | Xem một việc đã kiểm thế nào |
| `van-hanh/` | Sao lưu, phát hành, ký APK, FCM, TURN, sự cố lộ dữ liệu | Vận hành, phát hành |
| `phap-ly/` | Đánh giá tác động, Data Safety, báo cáo và khóa chat | Đụng dữ liệu người dùng |
| `nhat-ky/` | Nhật ký theo giai đoạn (GD0–GD4c…) và các đợt rà, gồm `AUDIT-MOBILE.md` (rà mobile ban đầu, 34 phát hiện) | Tra lịch sử một giai đoạn |
| `slide-tinh-nang/` | Bộ slide tính năng, ảnh màn hình và script chụp | Làm slide, báo cáo |
| `d9-tts-mau/` | Âm mẫu so sánh giọng đọc theo miền (có script dùng tới) | Việc giọng đọc |
| `archive/` | Bản thảo cũ trước khi gộp vào TDD | Chỉ khi cần tra lịch sử |

Mã chạy được không để trong `docs/`: kịch bản sinh báo cáo ở `../tools/tai-lieu-tdd/`, script chụp slide ở `../tools/chup-slide/`.
