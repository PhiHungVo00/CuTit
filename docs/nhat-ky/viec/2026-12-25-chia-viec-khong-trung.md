# 2026-12-25 — Chia việc không trùng

**Người/tên phiên agent:** Phiên Claude `claude/project-thread-3c6syn` (điều phối, rà); mã và tài liệu do OpenCode `deepseek-v4.1-flash-free#low` viết.

## Đã làm

- Thêm mẫu issue nhận việc `.github/ISSUE_TEMPLATE/nhan-viec.md` (không gắn label, có nhắc repo công khai không ghi khóa/mật khẩu/dữ liệu cá nhân).
- Viết lại mục 7 `AGENTS.md` cho gọn và thêm quy trình BẮT BUỘC khi được giao sửa bug/làm việc mới: chạy `node tools/ai-dang-giu/main.mjs <tệp hoặc từ khóa>` trước khi sửa; có người giữ thì KHÔNG sửa, báo lại ai/nhánh/issue nào và hỏi chủ dự án; chưa ai giữ thì mở issue nhận việc TRƯỚC khi sửa rồi đọc lại danh sách issue, hai issue trùng việc thì issue số nhỏ hơn được giữ. Giữ mẫu `gh issue create`, một việc – một nhánh – PR nháp sớm, bot chỉ nhắc, nhật ký mỗi việc một tệp; bỏ chữ `CODEOWNERS` ở câu đụng tệp.
- Thêm công cụ chỉ đọc `tools/ai-dang-giu/` (`main.mjs`, `lib.mjs`, `ai-dang-giu.test.mjs` bằng `node:test`, Node thuần không phụ thuộc): dò issue đang mở, PR đang mở kèm tệp của từng PR (tính cả `previous_filename`), nhánh `origin/*` có commit trong 7 ngày chưa vào `origin/main` (`git diff -z --name-only origin/main...<nhánh>`), worktree trên máy có tệp chưa commit (tính cả đường dẫn cũ khi đổi tên). So khớp đường dẫn (đúng/tiền tố thư mục/đuôi theo ranh giới `/`, nhận dấu `\` của Windows) và từ khóa không phân biệt hoa thường; bỏ `pnpm-lock.yaml`. Đánh dấu worktree/nhánh hiện tại `(của bạn)` và không tính là người khác giữ. Nguồn lỗi báo rõ `KHÔNG kiểm được <nguồn>`, không kết luận trống; mã thoát 0/1/2. Chỉ đọc, gọi lệnh ngoài bằng `execFileSync` với mảng tham số (không qua shell), `git fetch --quiet origin` không `--prune` (có `--no-fetch`), `GIT_OPTIONAL_LOCKS=0` khi chạy `git status` ở worktree.
- Bước kiểm thử công cụ trong `ci.yml` (job `core`) giờ chạy cả `tools/pr-overlap/overlap.test.mjs` và `tools/ai-dang-giu/ai-dang-giu.test.mjs`.
- Thêm `docs/QUY-TRINH-NHOM.md`: hướng dẫn tiếng Việt dễ hiểu cho người không chuyên (kiểm ai đang giữ trên GitHub lẫn bằng lệnh, mở issue theo link mẫu, đặt tên nhánh `<ten-ban>/<viec-ngan-khong-dau>`, mở PR nháp sau commit đầu, xử lý khi bot nhắc trùng tệp, nhật ký mỗi việc một tệp, đóng issue khi xong/bỏ, đoạn dán cho công cụ AI; lưu ý repo công khai không ghi khóa/dữ liệu cá nhân).
- Đổi quy tắc nhật ký trong `.claude/agents/tai-lieu.md` và `.claude/skills/kiem-truoc-khi-gop/SKILL.md` sang mỗi việc một tệp; giữ lời dặn giữ cả hai dòng khi nhánh cũ đã lỡ sửa tệp nhật ký cũ và bị xung đột.
- Thêm workflow `.github/workflows/nhac-trung-tep.yml` + công cụ `tools/pr-overlap/` (có test `overlap.test.mjs`), và bước chạy test trong `.github/workflows/ci.yml`.
- Thêm `.github/CODEOWNERS` theo các vùng ở `AGENTS.md` mục 1 (`*` đặt đầu, vùng cụ thể sau vì quy tắc khớp sau thắng).
- Thêm `docs/nhat-ky/viec/README.md`.

## Không làm

- Không đổi giao diện hay mã app.
- Không bật bảo vệ nhánh `main`.
- Không cài gói, không sửa `.claude/settings.json` hay `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`.

## Đã kiểm / chưa kiểm

- `node --test tools/pr-overlap/overlap.test.mjs tools/ai-dang-giu/ai-dang-giu.test.mjs`: 42/42 đạt (không gọi mạng).
- Chạy thật `ai-dang-giu` với `apps/gateway/src/app.ts` (73 worktree): tìm ra 1 worktree đang sửa dở; lần đầu mất 6 phút 23 giây, sau khi chạy song song còn 72 giây.
- Chạy thử chỉ đọc `pr-overlap` với PR 374: báo 9 PR trùng, đều ở tệp nhật ký cũ; không đăng gì.
- Đã sửa: issue do chính nhánh mình mở không còn bị tính là người khác giữ.
- Chưa kiểm: đăng/sửa bình luận thật trên GitHub (PR này không trùng tệp thì không có bình luận); PR từ fork/dependabot (token chỉ đọc) trên GitHub thật; form mẫu issue (chỉ hiện khi đã vào `main`); chạy trên máy thành viên khác.
