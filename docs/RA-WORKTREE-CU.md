# Rà thư mục phụ cũ (`.claude/worktrees/`) — 05/12/2026

Chỉ đọc: **chưa xóa, reset, stash hay commit gì** trong thư mục khác. Mốc so: `origin/main` = `b1d72c7`. Ảnh chụp tại thời điểm rà; phiên đang chạy có thể đã đổi.

**Cách so:** cây tệp ở đầu nhánh trùng một commit trong `main` ⇒ không mất gì; tệp chưa commit so theo nội dung với lịch sử `main`; thêm `gh pr list --state all`.

**Vì sao nhiều nhánh "ahead" hàng trăm commit:** chúng bắt đầu từ gốc lịch sử cũ (`aa892eba1`), còn `main` bắt đầu từ `622eba6bb` (có vẻ lịch sử đã được viết lại). Không phải việc bị sót.

`.codex/`, `.agents/` (11 tệp chưa theo dõi ở nhiều thư mục) và `.claude/data/` là tệp công cụ tự sinh, không tính là việc thật. Thư mục chính cũng có `.codex/`, `.agents/`.

## 1. Xóa được

| Thư mục | Vì sao |
|---|---|
| `gd0-nen-mong`, `gd1-lo-trinh`, `gd2-ky-nang-viet`, `gd2b-xung-ho-truyen`, `gd3-hoi-thoai`, `gd4-ban-be`, `gd4-huy-hieu`, `gd4-tre-em`, `go-che-do-tre-em`, `duyet-noi-dung`, `viec-ky-thuat-sot`, `r10-goi-dau`, `noi-tien-do`, `kind-leakey`, `mobile-optimization-review` | Lịch sử cũ, cây tệp đã có trong `main`. `mobile-optimization-review`: chỉ bớt 18 dòng `AGENTS.md` và thêm `launch.json`; `.env` không có giá trị nào khác `.env.example` |
| `da2-t4-lich-su`, `thiet-ke-5a-7`, `vibes-code-dev-plan`, `beautiful-jones` | Như trên, sạch (`beautiful-jones` còn phiên đang mở: lưu trữ phiên trước) |
| `dot1-am-thanh`, `dot1-cutit-icon`, `dot1-ui-token-icon`, `dot2-ho-so-cai-dat`, `dot2-khung`, `dot3-conv-vision-speech`, `dot3-knowledge-learner`, `dot3-path-practice` | Cây tệp đã có trong `main`; chỉ còn tệp sqlite của công cụ |
| `apk-signing`, `bold-albattani`, `da4-t1-contract-366d75`, `da4-t13-calls-gw-2`, `da4-t2-phac-ui`, `da4-thiet-ke`, `da5a-t6-admin-web`, `intelligent-goldwasser`, `strange-bohr`, `interesting-yonath` | Đầu nhánh nằm trong `main`, không có việc dở |
| `avd-chat-goi` (`tam/avd-16-17`) | Nhánh gộp tạm; ảnh chưa commit đã có trong lịch sử `main`; tệp `3` là rác |
| `recursing-davinci` | Commit thừa chỉ là commit gộp (cây đã có trong `main`). Tệp test hợp đồng chưa commit là bản nháp; `main` đã có tệp cùng tên |
| `da3-t1-schema` | 14/15 tệp đã có trong lịch sử `main`; còn nhật ký đang xung đột dở |
| `da4-t11-push-native` | PR #80 đã gộp. Phần dở (cuộc gọi video qua push, hủy token khi đổi người) `main` đã làm theo cách khác (`callKind`, `this.disable()`) |
| `da4-t13-calls-gw-7ce316` | Bản nháp cuộc gọi; bản thật là PR #73. `limiter.ts`, `signaling.ts` không có tên đó trong `main` (so theo tệp, chưa so từng hành vi) |
| `da5a-t5-hang-cho` | Bản nháp; bản thật là PR #54, `main` đã có `signedUrl.ts` và test cùng tên (chưa so từng hành vi) |
| `sua-test-e2e` | PR #44, #53 đã gộp; bản nháp phác UI/FCM/TURN, `main` đã có bản sau |
| `da3-t4-xoa-dang-xuat` | Nhánh `claude/nhom-backlog-984fdd` đã đẩy lên GitHub (PR #37 đóng, **chưa vào main**; giữ nhánh remote nếu còn cần backlog nhóm). Tệp dở trong `01-nen-tang/` là đồ build sót của PR #34 (đã đóng) |
| `da8-t6-apk-native-261d65` | Thư mục rỗng, git không còn đăng ký |
| `Temp/base-main` | Thư mục đã mất, chỉ cần `git worktree prune` |

## 2. Cần giữ

| Thư mục | Vì sao |
|---|---|
| `zealous-bell` (phiên thử Postgres) | **Sửa đăng nhập/token chưa commit** (6 tệp + `auth-concurrency.test.mjs`), chưa vào `main` |
| `bo-thu-model-ai` | **Công cụ chấm model `eval:llm` không có trong `main`**, nhánh **chưa đẩy** lên GitHub. Tài liệu thiết kế trong `main` vẫn nhắc `eval:llm` |
| `busy-haslett` | Spike chuyển cảnh/âm trên Android (ghi "không gộp") và `THU-CHUYEN-CANH-AM-ANDROID.md`, chưa đẩy |
| `ci-cd-9e1d23` | Phiên điều phối gốc; có `apps/host-shell/.env.local` |
| `fervent-murdock`, `unruffled-snyder`, `amazing-boyd` | Phiên đang dùng; `unruffled-snyder` có `google-services.json` |

Với `bo-thu-model-ai` và `busy-haslett`: commit nằm ở **nhánh**, nên xóa thư mục vẫn còn, miễn **không xóa nhánh** (nên đẩy lên GitHub trước).

## 3. Chưa chắc

| Thư mục | Vì sao |
|---|---|
| `luat-moi-ux` | `docs/slide-tinh-nang/anh/manifest.json` sửa chưa commit (48 dòng mới, chưa từng có trong `main`). Có vẻ do chạy lại script chụp ảnh; cần người làm slide xác nhận |

## Trước khi xóa

- Thư mục có việc dở ở nhóm 1: nếu muốn chắc, lưu bản vá (`git diff HEAD` **và** chép tệp chưa theo dõi) ra ngoài trước; xóa rồi không lấy lại được.
- Chỉ gỡ thư mục (`git worktree remove`), **không** xóa nhánh.
- Phiên Claude cũ gắn với thư mục đã gỡ có thể không mở tiếp được.
