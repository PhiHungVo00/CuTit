# Web mở trang con báo lỗi sau khi cập nhật (issue #402)

Nhánh: `claude/project-thread-pww4fp`.

## Nguyên nhân
- Mọi bản phát hành dùng chung một precache của Workbox. Bản cũ kích hoạt trong lúc bản mới đang cài thì bước dọn xóa mất tệp của bản mới, gồm `index.html`.
- Khi thiếu `index.html`, service worker tải `/index.html`; Cloudflare Pages trả 308 về `/`, trình duyệt không nhận phản hồi đã chuyển hướng cho điều hướng, nên báo `ERR_FAILED`.

## Đã làm
- `apps/host-shell/src/sw.ts` (mới): service worker tự viết thay bản Workbox sinh ra. Cache `becutit-shell-v1`; tải `index.html` qua `/`; thiếu tệp thì lấy lại và ghi bù; không dọn cache khi còn bản mới đang cài/chờ; tự nhận quyền ngay chỉ khi bản đang chạy đã mất `index.html`.
- `apps/host-shell/vite.config.ts`: khối `VitePWA` chuyển sang `injectManifest`.
- `apps/host-shell/e2e/update-sw.spec.ts`, `e2e/legacy-sw.fixture.js`: máy chủ thử trả 308 như Cloudflare; ba ca mới (mất `index.html`, ba bản nối tiếp, máy đang hỏng).
- Không dùng kiểm tra toàn vẹn (SRI): Cloudflare chèn thêm script vào HTML khi trình duyệt tải.
- Không đổi giao diện.

## Ai viết
- agy `gemini-helium-high` viết mã sửa và test. OpenCode DeepSeek, agy Sonnet (đặt lại sau khoảng 67 giờ) và Codex Business đều hết lượt. Claude rà và sửa một chỗ trong test ca ba bản (điều khiển từ trang trống vì trang app tự tải lại).

## Đã kiểm
- Bản build cũ: ca "mất index.html" và "ba bản" đỏ với `ERR_FAILED`; hai ca còn lại xanh (ca máy đang hỏng xanh cả trước khi sửa: khi không còn tab nào, bản phát hành mới tự kích hoạt).
- Bản build mới: `update-sw.spec.ts` 4/4 xanh.
- Toàn bộ trên máy: `lint:boundaries` 0 vi phạm, `size` không mục nào vượt, e2e 532 xanh / 111 bỏ qua / 1 đỏ (`ban-be-nhom`, quá 90 giây; đỏ cả khi dùng service worker cũ, CI của `main` xanh ca này).
- `pnpm test` trên máy: `gateway#test` đỏ (thiếu `pg_dump` và vài bài 401/403); nhánh không đụng Gateway, chờ CI kết luận.
- Chưa kiểm: trên app.becutit.me sau phát hành.

## Vá sau `/code-review high` (PR 403)
- Không ghi `index.html` của bản khác vào cache của bản này; tải lại khi trình duyệt giữ nhầm HTML cho tệp mã; `activate` không chờ tải bù; xét đúng bản đang chạy trước khi tự nhận quyền; khóa (Web Locks) giữa dọn và cài; Cache Storage lỗi thì lấy từ mạng.
- Kiểm: `update-sw`, `update`, `csp` 14/14; `update-sw` chạy lặp 8/8.
- Chưa có test riêng cho ba đường: `index.html` của bản khác, HTML kẹt trong HTTP cache, Cache Storage lỗi.
