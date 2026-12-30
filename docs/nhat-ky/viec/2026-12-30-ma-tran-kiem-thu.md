# Ma trận và kiểm thử khói theo route

Phiên Codex trong worktree `wt-y2/tests`, phụ trách phần kiểm thử được giao ở issue #573.

- `docs/qa/MA-TRAN-KIEM-THU.md` lập danh mục 42 route Host, 16 mục Admin, 4 trang Landing và 228 route Gateway, kèm bài kiểm, cờ tính năng và khoảng trống. Rà cả route chia sẻ sự kiện khai báo trong scope Gateway lồng.
- `tools/kiem-ma-tran-route.mjs` đối chiếu route khai báo với dòng ma trận bằng Node. `.github/workflows/ci.yml` thêm bước đối chiếu ở `core` và đặt tên vài bước theo phần đang kiểm.
- `apps/host-shell/e2e/khoi-route.spec.ts` kiểm link camera cũ, đường dự phòng của chat khi bật cờ và đường bất kỳ ngoài danh mục. `apps/admin/e2e/khoi-route.spec.ts` dùng fixture Gateway Fastify với PGlite trong RAM để mở Số liệu, Việc nền, Nhân viên và Thông báo. `apps/gateway/test/media.test.mjs` bổ sung kiểm phục vụ ảnh Fluent qua route công khai.
- Đã chạy `node --check` cho script và ba tệp kiểm thử, `node tools/kiem-ma-tran-route.mjs`, `git diff --check`, kiểm YAML và xác nhận 232 tên tệp tham chiếu tồn tại. Trong bản sao tạm, thêm lần lượt route Host, Admin, Landing, Gateway trong scope và Gateway dạng `.route()`. Cả năm lần trả mã 1 và nêu đúng dòng thiếu. Bản sao nguyên vẹn trả mã 0.
- Chưa chạy Playwright, bộ kiểm Gateway cần `dist`, build hay đo thời gian CI. Worktree chưa có dependency và bản dựng. Mã và cấu hình hiện ở worktree để phiên điều phối kiểm tiếp trên CI.
