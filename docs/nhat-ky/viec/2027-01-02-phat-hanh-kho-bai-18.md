# Phát hành kho bài bản 18 lên máy chủ thử (02/01/2027)

Chủ dự án duyệt trong chat dự án. Chỉ phát kho bài: không cập nhật Gateway, không migration.

## Đã làm

- Chờ workflow "Phát hành" thành công trên `83ecc3f3` (chứa PR 657, `ebdf69b9`); web và APK là 1.0.103.
- Sao lưu nội dung bản 17 ra tệp: `~/.becutit/sao-luu/sao-luu-noi-dung-truoc-ban18-20270102.json` (SHA-256 `8a2d81bb…c8372b`).
- Chạy thử rồi ghi bản 18 (16:44 VN) bằng `~/.becutit/tools/phat-hanh-ban18.mjs` + `unit-0a.json` (khớp `main`), `BAN_GOC=17`, `THAT`.
- Đổi `unit:u0a` (14, 6, 10, 8, 10, 6, 12 mục); thêm tiếng mẹ, dê, ví, tô, nơ ba miền vào `u0a-*` (dùng đúng tệp của `u0c`), audioMap cũ giữ nguyên.

## Đã kiểm

- Manifest công khai: version 17 → 18; chỉ `u0a`, `u0c` và gói chung đổi (5 tiếng, 5 tranh nay hai chương cùng dùng nên chuyển sang gói chung).
- 15 tệp tiếng mới tải được (HTTP 200).
- app.becutit.me trên trình duyệt mới: tải gói đúng mã băm bản 18; bài "a và o" hiện thẻ tô chữ, ghép "cá" chấm đúng; `u0al3` và `u0cl4` mở được, tranh không hỏng, không có yêu cầu lỗi.

## Chưa kiểm

- APK trên máy thật, bản app cũ, micro; chưa nghe giọng bằng tai.

## Ảnh hưởng bản cài cũ

- Dưới 1.0.60: ẩn cả chương Nguyên âm. Bản 1.0.60: vài câu ghép ở chương Phụ âm ít lựa chọn hơn.

## Cách lùi

1. Trang quản trị → Phát hành → lùi về bản 17 (quyền chủ app). Bản 17 được phát lại thành bản mới, kèm bản đồ tiếng cũ.
2. Bài `u0a` mới vẫn là mục `approved` trong `content_entries`: phải khôi phục mục đó trước lần phát hành sau, nếu không sẽ phát lại bài mới.

## Lưu ý cho lần sau

- Gateway đang chạy (`da807c6a`) còn đóng sẵn `u0a` cũ: script phát bài đóng sẵn sẽ coi `u0a` là khác và trả về bài cũ nếu `CHO_PHEP` cho phép. Cập nhật Gateway trước.
