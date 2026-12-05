# Mục lục `docs/thiet-ke/`

Đề xuất thiết kế, bản phác, nguồn âm thanh/hình và ảnh chụp kiểm thử. Cột "Nhật ký" là mã dòng trong [`NHAT_KY_CHUYEN_DOI_MOBILE.md`](../NHAT_KY_CHUYEN_DOI_MOBILE.md) (tìm theo mã). Ngày là ngày ghi trong lịch sử git.

## Tài liệu

| Tệp | Một câu mô tả |
|---|---|
| [NGUYEN-TAC-UI-UX.md](NGUYEN-TAC-UI-UX.md) | Nguyên tắc UI/UX 4 nhóm có số đo, dùng ở khâu thiết kế |
| [KIEM-KE-GIAO-DIEN.md](KIEM-KE-GIAO-DIEN.md) | Kiểm kê giao diện trước khi làm lại (20/11) |
| [GIAO-VIEC-CODEX-THIET-KE-GIAO-DIEN.md](GIAO-VIEC-CODEX-THIET-KE-GIAO-DIEN.md) | Đề bài giao Codex thiết kế lại giao diện (04/12) |
| [CAU-LENH-TAO-TU-THE.md](CAU-LENH-TAO-TU-THE.md) | Câu lệnh Gemini tạo bộ tư thế Bé Cu Tít |
| [KHAO-SAT-AI.md](KHAO-SAT-AI.md) | Khảo sát hiện trạng AI trong mã (20/11) |
| [DE-XUAT-AI-THAY-THE.md](DE-XUAT-AI-THAY-THE.md) | Phương án nhà cung cấp AI thay thế |
| [NGUON-API-FREE-THEM.md](NGUON-API-FREE-THEM.md) | Nguồn API miễn phí bổ sung để xếp tầng ở Gateway |
| [NGHIEN-CUU-AI-TUONG-TAC.md](NGHIEN-CUU-AI-TUONG-TAC.md) | Khối bài tập bấm được trong chat và Cu Tít chủ động |
| [NGHIEN-CUU-AM-THANH-CHUYEN-DONG.md](NGHIEN-CUU-AM-THANH-CHUYEN-DONG.md) | Nghiên cứu âm thanh giao diện và chuyển động |
| [DE-XUAT-DANG-NHAP-PHAN-QUYEN.md](DE-XUAT-DANG-NHAP-PHAN-QUYEN.md) | Đề xuất đăng nhập, phân quyền, trang quản trị |
| [DE-XUAT-TRIEN-KHAI.md](DE-XUAT-TRIEN-KHAI.md) | Đề xuất triển khai: tên miền miễn phí, DB, FE, BE |

Hai ảnh lẻ: `nhan-vat-mau-cu-tit.webp` (ảnh mẫu nhân vật) và `tu-the-gemini-ban-1.webp` (ảnh gộp các tư thế do Gemini tạo, nhật ký 64).

## Thư mục

| Thư mục | Chứa gì | Đợt / ngày | Nhật ký |
|---|---|---|---|
| `anh-chup/` | 2 ảnh icon, splash; `du-an-1/`, `du-an-1b/`, `dot2/`: ảnh màn hình khi kiểm dự án 1 và 1b | 20–21/11 | 83, 85, 96, 104 |
| `anh-chat-goi/` | `android/`: ảnh thử chat và gọi trên máy ảo | 22/11 | AVD-16-17, 119 |
| `anh-dang-nhap/` | Ảnh giao diện đăng nhập, tài khoản (vi/en, sáng/tối) | 22/11 | DA3-T7 |
| `anh-du-an-2/` | `android/`: ảnh kiểm toàn dự án 2 trên máy ảo | 22/11 | DA2-T9 |
| `anh-tinh-huong/` | Ảnh tình huống hội thoại rẽ nhánh (web và Android) | 21/11 | DA2-T3, 109 |
| `soi-fe/` | Báo cáo soi giao diện [`BAO-CAO.md`](soi-fe/BAO-CAO.md), ảnh `anh/` và `anh-p1/` | 21–22/11 | 100, 104, DA1b-P1 |
| `am-thanh/ung-vien/` | Âm ứng viên **bản 1** (Kenney CC0), chưa dùng trong app, **giữ lại** | 20/11 | 70 |
| `am-thanh/v2/` | Âm bản 2 tự tổng hợp, có `tao-am.py`; `v2/ung-vien/` là ứng viên riêng của bản 2 | 20/11 | 72 |
| `am-thanh/v3/` | Âm bản 3 (làng quê), `chon/`, `que/`, `lai/`, `nen/`, có `tao-am.py` | 20/11 | 74 |
| `am-thanh/giay-phep-kenney/` | Bản sao giấy phép CC0 của bộ âm bản 1 | 20/11 | 70 |
| `ban-phac/` | Bản phác HTML bấm được (hồ sơ, cài đặt, bạn bè, góp ý, trang giới thiệu…) | 20–26/11 | 78, 115, DA4-T2 |
| `nhan-vat/` | Ảnh gốc 12 tư thế Cu Tít (`cutit-icon-app.webp` là nguồn mặc định của `make-icons.mjs`) | 20/11 | 64 |
