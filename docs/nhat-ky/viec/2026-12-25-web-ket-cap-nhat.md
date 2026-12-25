# Web kẹt ở thẻ "cần cập nhật" (#386)

Người làm: phiên Claude điều phối (nhận lại việc từ phiên trước đã dừng khi chưa có mã). Nhánh `claude/project-thread-bv3om1`.

## Nguyên nhân (`apps/host-shell/src/update/web.ts`)
1. `updateSW(true)` của vite-plugin-pwa chỉ gửi SKIP_WAITING. Lệnh tải lại được gắn khi workbox phát sự kiện `waiting` (200 ms sau `installed`); ta kích hoạt ngay lúc `installed` nên sự kiện đó có thể không bao giờ phát.
2. SW mới cài quá 8 s (precache ~300 tệp, ~3,3 MB) ⇒ `location.reload()` trả lại bản cũ, thẻ hiện lại.
3. Cùng loại: chưa có `registration` thì tải lại ngay; có cả `waiting` cũ lẫn `installing` mới thì lấy nhầm bản cũ; không có gì mới để cài vẫn tải lại.

Đã tái hiện trong Chrome thật: đường số 2 (SW cài quá 8 s). Đường số 1 mới suy ra từ mã thư viện và test giả lập.

## Đã làm
- `web.ts`: tự chờ worker mới nhất cài xong (tối đa 120 s), tự nghe `controllerchange`/`activated` rồi mới gửi SKIP_WAITING, tải lại một lần; không cài được thì báo lỗi, không tải lại.
- Thẻ có trạng thái "Đang tải bản mới…", chống bấm lặp; thêm lỗi `webNotReady` (vi/en).
- Nút "Kiểm tra cập nhật" trong Cài đặt: thấy ngay bản đang cài, không chờ 8 s.
- Cài xong mà đang trong bài học/âm thanh thì không tải lại, hiện thẻ khi rảnh. Thẻ lỗi có nút thử lại.
- Test mới, `e2e/update-sw.spec.ts` chạy service worker thật.

## Ai viết mã
agy `gemini-helium-high` (logic, giao diện, e2e). OpenCode, Codex, agy Sonnet đều hết lượt. Claude sửa 2 dòng (bắt lỗi `getRegistration`, điều kiện trễ trong e2e).

## Đã kiểm
- Vitest `src/update`: 128/128. Test mới trong `channel.test.ts` đỏ 10 ca trên `web.ts` cũ.
- e2e SW thật (máy chủ dự án, Chrome, pixel-7 và 320 px): mã cũ không lên bản mới sau 60 s; mã mới đạt.
- `build`, `lint:boundaries`, `size` đạt, không nâng trần.

## Chưa kiểm
- Toàn bộ e2e và CI (chờ PR). Chưa thử trên app.becutit.me và điện thoại thật.
- `tsc` cả host-shell còn báo lỗi ở tệp ngoài phạm vi (liên kết gói trong worktree cũ); CI sẽ kiểm sạch.

## Người đang kẹt bản cũ
Mã cũ đang chạy trong máy họ nên bản sửa không tác động lần đầu: mở app, đợi khoảng 1 phút, đóng HẾT tab và cửa sổ app, mở lại. Không xóa dữ liệu trang (mất phiên khách).

## Ghi chú
Máy chủ web trả `sw.js` với `max-age=14400` (trái chú thích trong `_headers`); trình duyệt vẫn hỏi lại tệp SW chính nên không chặn cập nhật. Chưa đổi.
