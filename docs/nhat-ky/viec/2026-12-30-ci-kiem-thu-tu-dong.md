# 30/12/2026 — CI kiểm thử tự động cho từng phần (issue #573)

Phiên: Claude project-thread "CI kiểm thử tự động"; code do agy viết (Sonnet 5.5 medium, hết hạn mức giữa chừng), Claude rà và sửa bộ chọn trong spec quản trị. Codex không chạy được (chế độ tự động chặn lệnh không sandbox).

## Làm gì
- `ci.yml`: job `flag-e2e` chạy mọi lần (PR và main) với cờ bật như `phat-hanh.yml`: nhiệm vụ học, chuỗi cùng bạn, chăm chỉ, thử thách 1–1, sự kiện nhóm; nằm trong `verify`. Bốn workflow `*-smoke.yml` giữ nguyên.
- `tools/phu-test/`: `kiem-co` (cờ phát hành phải có job e2e), `kiem-co-chay` (đỏ nếu spec bắt buộc 0 ca chạy), `kiem-phu` (route Gateway, màn quản trị, màn app mới phải khai báo trong `app.json` / `quan-tri-may-chu.json` kèm test).
- `thu-emulator.yml`: chạy thêm hằng đêm và khi đổi mã native.
- Spec mới: `apps/admin/e2e/phu-man-chua-kiem.spec.ts` (6 ca), `apps/host-shell/e2e/phu-test-tab-luyen-tap-cai-dat-tro-giup.spec.ts`.

## Sửa sau lượt rà trước khi gộp
- Thêm `phu-su-kien-nhom-nguoi-hoc.spec.ts` (agy Gemini viết) và job CI cho nó; `start-e2e-gateway.mjs` chuyển tiếp cờ sự kiện nhóm (trước đó bị bỏ, job bật cờ phía người học không có tác dụng ở Gateway). Trên máy: 4/4 lần đạt (`--repeat-each=4`); 1 lần đỏ khi chạy chung 5 spec vì chờ ẩn tên quá 5 giây, đã nới lên 20 giây.
- `kiem-phu` quét cả thành phần trong admin và MFE; `kiem-co-chay` yêu cầu đúng tên ca (không xanh giả nhờ ca cờ tắt).

## Đã kiểm
- `node --test tools/phu-test/*.test.mjs`: 19/19. `kiem-phu`, `kiem-co`: xanh.
- Trên máy, `--repeat-each=3`: spec quản trị 18/18; spec app (pixel-7, android-nho-320) 42/42.
- 206 endpoint Gateway đều có chuỗi đường dẫn trong test hiện có (dò bằng chuỗi, không phải đo độ phủ dòng).

## Chưa kiểm / còn thiếu
- Job `flag-e2e` mới chỉ chạy được trên GitHub.
- `app.json` còn 1 mục chưa phủ trên trình duyệt: thông báo đẩy (chỉ chạy trên app Android). Ca mới `phu-test-thong-bao-va-giu-cho.spec.ts` đã phủ biểu ngữ dịch vụ, thông báo một lần và màn giữ chỗ Bạn bè (28 đạt, 4 bỏ qua đúng điều kiện, cả bật và tắt chat).
- Đối chiếu tính năng ↔ test một phần theo tên ca, chưa đọc hết nội dung.
- App React Native (`apps/mobile`) chưa ở trên `main`, chưa nằm trong bảng phủ.
