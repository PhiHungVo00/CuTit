# Gộp main vào nhánh nâng thư viện #400 ngày 27/12

- Phiên Codex trong worktree `nang-thu-vien-400`, nhánh `claude/project-thread-qnqm4a`. Do thiếu ref `de-base`, rà từ tổ tiên chung `a8b5bba3` đến `origin/main` (`f5a55e2b`).
- Giải xung đột `packages/contracts/src/api/content.ts`, giữ `hash` và `baseHash` bắt buộc, `doc` phản hồi tùy chọn như Zod 3 và `z.record(z.string(), z.unknown())` cho nội dung yêu cầu cập nhật. Rà các thay đổi về schema, xử lý lỗi kiểm tra dữ liệu, Fastify và lỗi DB trong phần mã mới.
- `packages/contracts/test/zod-runtime.test.mjs` thêm `hash` vào dữ liệu mẫu của test hồi quy Zod 3 về `doc` tùy chọn. Giữ nguyên cả hai assertion cho trường thiếu và trường có giá trị `undefined`.
- Frozen install, build 22/22 và `lint:boundaries` đạt. `db:generate --name kiem` báo `No schema changes` và không sinh tệp.
- Vite và size-limit đạt 59/59 ở cả hai cấu hình với DSN giả. JS tải đầu lần lượt 73,13 và 73,30 kB gzip trên trần 73,4 kB. Chi phí mở Tin nhắn lần đầu là 65,69 và 66,84 kB trên trần 67,3 kB. Giữ version host-shell 1.0.60 và các trần hiện có.
- Lượt Turbo toàn repo kết thúc 42/44 tác vụ. Contracts đỏ do dữ liệu mẫu của test `doc` thiếu `hash` trên lượt đầu, chạy lại toàn bộ Contracts sau khi bổ sung đạt 106/106. Gateway đạt 1.305/1.325, có 16 ca bỏ qua theo điều kiện sẵn có. Ba ca lỗi đã biết là hai ca `backup-azure` thiếu `pg_dump` và một ca Google trả 401 trong `data-isolation`. Node tính thêm test cha của `data-isolation` vào tổng bốn lượt lỗi.
- `git diff --check` sạch và index hết xung đột. Merge vẫn mở ở bước chờ commit.
