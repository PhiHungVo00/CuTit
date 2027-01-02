# Sửa cú pháp YAML trong workflow `phat-kho-bai.yml`

- **Issue:** #682
- **Nhánh:** `claude/project-thread-pzb1fo`
- **Người/phiên agent:** Phiên Antigravity (Gemini Helium High)

## Làm gì
- Thụt thêm 10 dấu cách cho khối lệnh Python (từ `import json, sys` đến `' "$EXPECTED")"`) ở bước "Kiểm tra manifest công khai sau khi ghi" trong workflow để khớp mức thụt của khối `run: |`, giữ nguyên mức thụt tương đối 4 dấu cách của Python.
- Thêm test kiểm tra mọi tệp `.github/workflows/*.yml` (không thêm thư viện mới, xử lý CRLF): mọi dòng không rỗng bắt đầu ở cột 0 phải là khóa cấp cao nhất (`tên:`) hoặc chú thích `#`.

## Tệp đã sửa / thêm
- `.github/workflows/phat-kho-bai.yml`
- `apps/gateway/test/phat-kho-bai.test.mjs`
- `docs/nhat-ky/viec/2027-01-02-sua-yaml-nut-phat-kho-bai.md`

## Kiểm tra
- **Chưa chạy kiểm nào** (theo yêu cầu chỉ đọc và sửa tệp, không chạy lệnh; người giao việc sẽ tự kiểm, commit và mở PR).

## Kiểm thêm (phiên Claude giao việc, sau khi agy sửa)
- PyYAML đọc được tệp workflow; `bash -n` đạt cho cả 4 khối `run`; Python nhúng biên dịch được.
- Quy tắc của test mới: bản mới 0 dòng sai, bản cũ 9 dòng sai. Cả bộ test để CI chạy.

## Máy chủ thử (cùng ngày, chủ dự án yêu cầu "cài lệnh phát kho bài")
- Đã cài `deploy/azure/cap-nhat-tu-github.sh` bản `main` vào `/opt/becutit/` (root:root 0755), SHA-256 `6bf3f7b2…8858`.
- Bản cũ giữ ở `/opt/becutit/cap-nhat-tu-github.sh.bak-20270102T152010Z`.
- Gửi `kho-bai thu` trên máy: nhánh mới chạy, từ chối đúng vì Gateway đang chạy chưa có `dist/tools/phat-kho-bai.js`.
- Chưa chạy được nút `thu`; không chạy `ghi`.
