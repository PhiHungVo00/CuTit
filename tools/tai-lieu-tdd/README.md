# Kịch bản dựng báo cáo thiết kế kỹ thuật

## Đang dùng (báo cáo 3.0)

| Tệp | Việc |
|---|---|
| `bao_cao.py` | Nội dung báo cáo, ghi ra `docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx` |
| `khung_word.py` | Kiểu chữ, bảng, khối mã, hình, mục lục |
| `kiem_bao_cao.py` | Kiểm đường dẫn, gói, API, tuyến đường, tên trong mã và con số của báo cáo có khớp repo không |
| `so-do/` | Nguồn HTML của hai sơ đồ, `ve.cjs` vẽ ra PNG |

Chạy ở gốc repo, cần `python-docx` (có thêm LibreOffice và `pdftotext` thì mục lục có sẵn số trang):

```bash
node tools/tai-lieu-tdd/so-do/ve.cjs
python3 tools/tai-lieu-tdd/bao_cao.py
python3 tools/tai-lieu-tdd/kiem_bao_cao.py
```

Sửa nội dung thì sửa `bao_cao.py`, đừng sửa thẳng tệp Word: lần dựng sau sẽ ghi đè.
Chữ trong ảnh sơ đồ và câu văn không có mã thì công cụ không kiểm được, phải đọc lại bằng mắt.

## Cũ, không bảo trì

`build_*.py`, `generate_*.py` là kịch bản của đợt đầu dự án (04/10), sinh bản 2.0. Nhiều đường xuất ghi cứng
đường dẫn trên máy tác giả. Đừng chạy: chúng ghi đè tệp Word bằng nội dung đã lỗi thời.
