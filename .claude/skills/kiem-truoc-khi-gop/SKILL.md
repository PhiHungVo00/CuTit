---
name: kiem-truoc-khi-gop
description: Quy trình kiểm bắt buộc trước khi gộp một nhánh/PR vào main của dự án Bé Cu Tít — build, test, ranh giới MFE, ngân sách bundle, e2e, CI, emulator khi đụng native, nhật ký. Dùng mỗi khi sắp merge, đẩy lên main, hoặc khi người dùng hỏi "gộp được chưa".
---

# Kiểm trước khi gộp

Chỉ gộp khi **mọi bước** đạt. Bước nào đỏ thì phân biệt nhiễu (chạy lại 2–3 lần, so với main) và lỗi thật. Không nới **ngân sách hiệu năng** (LCP, TBT, gói đầu JS, thời gian phản hồi một lần chạm) hay timeout để cho qua.
Nâng bất kỳ trần ngân sách nào, kể cả vài trăm byte CSS, **phải được chủ dự án duyệt** (quy tắc 6 trong `docs/thiet-ke/QUY-TAC-CHU-DU-AN.md`); được duyệt thì ghi lý do trong `apps/host-shell/.size-limit.cjs` và nhật ký.

1. **Cập nhật nhánh theo main** (`git fetch && git merge origin/main`). Gỡ xung đột:
   - Nhật ký: mỗi việc một tệp `docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md` nên không đụng nhau. Nếu nhánh cũ đã lỡ sửa tệp nhật ký cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` và bị xung đột thì giữ cả hai dòng.
   - Migration trùng số (`apps/gateway/drizzle/`): xóa migration và snapshot của nhánh vào sau, lấy journal của main, chạy `pnpm --filter @vietlearning/gateway db:generate --name <ten>`, so SQL với bản gốc.
   - `apps/host-shell/.size-limit.cjs`, `app.ts`, `contracts/api/index.ts`: giữ mục của cả hai bên.
**Bước 2–6 chạy trên GitHub (quy tắc 25/12/2026):** mở PR nháp rồi lấy CI xanh làm bằng chứng cho build, test, ranh giới, size và e2e; bước 6 dùng workflow `thu-emulator.yml` cho các luồng workflow bao phủ. Lệnh dưới đây chạy trên máy để tìm nguyên nhân khi CI đỏ và để kiểm các phần ngoài phạm vi CI (bước 2b vẫn luôn kiểm).

2. `pnpm install`, rồi `pnpm build` (22/22).
2b. Đổi `packages/content/src/data/**` mà `packages/content/src/data/release.json` không đổi ⇒ **dừng**: chạy `pnpm content:snapshot --from-bundled` (hoặc `--from <gateway-url>` để lấy từ bản phát hành thật), rồi commit `release.json`. Bài `content-snapshot.test.mjs` ở `packages/contracts` sẽ đỏ nếu quên.
3. `pnpm test` (35/35 task), `pnpm lint:boundaries` (0 vi phạm).
4. `VITE_GATEWAY_URL=http://localhost:<cổng GW> pnpm --filter @vietlearning/host-shell build`, rồi `pnpm --filter @vietlearning/host-shell size`. Không mục nào "exceeded".
5. e2e trong `apps/host-shell`: `E2E_PORT=<cổng UI> E2E_GATEWAY_PORT=<cổng GW> npx playwright test --reporter=line`. Mỗi phiên dùng **cổng riêng** để không đụng phiên khác.
6. **Đụng native/khởi động/tài khoản/đồng bộ/camera/micro** ⇒ kiểm trên giả lập Android. Workflow `thu-emulator.yml` chỉ đi qua màn Học, Tài khoản và Đăng nhập, với camera, micro và âm thanh đều tắt. **Bắt buộc chạy skill `thu-tren-emulator` trên máy** nếu thay đổi đụng đến camera, micro, âm thanh hoặc hành vi native khác ngoài phạm vi workflow.
6b. **Plugin và công cụ**:
   - **`/code-review`** (lệnh có sẵn của Claude Code): chạy `/code-review high` (không kèm số PR: rà diff của nhánh đang đứng, dùng được trước khi mở PR); sau khi mở PR ở bước 7 có thể chạy lại dạng `/code-review high <số PR>` trước khi gộp. Chỉ sửa phát hiện có độ tin cậy cao (có thể thêm `--fix`); phát hiện còn nghi ngờ thì ghi vào PR. Mức `max` và `ultra` (đám mây, tính phí) chỉ chạy khi người dùng yêu cầu, ví dụ một lần trước khi phát hành.
   - **`/simplify`** (tùy chọn): PR lớn thì chạy một lượt dọn trùng lặp/đơn giản hóa trước khi mở PR; nó không tìm lỗi, việc đó là của `/code-review`.
   - **Trợ năng (miễn phí, không dùng plugin Axe trả phí)**: PR có đổi giao diện thì
     (1) `npx playwright test a11y` (e2e/a11y.spec.ts, `@axe-core/playwright` mã nguồn mở, WCAG 2.0–2.2 A+AA gồm vùng chạm, mọi màn trong `SCREENS` × sáng/tối × 2 cỡ) phải 0 vi phạm serious/critical — màn mới thì thêm vào `SCREENS`;
     (2) Lighthouse a11y giữ 100 (`pnpm --filter @vietlearning/host-shell perf`).
     (Nguyên tắc UI/UX `docs/thiet-ke/NGUYEN-TAC-UI-UX.md` dùng ở khâu thiết kế, không phải bước kiểm này.)
   - **Android Emulator QA**: dùng kèm skill `thu-tren-emulator` để chụp màn hình, xem UI và lấy logcat.
   - **Playwright MCP**: xem nhanh hoặc chụp màn hình trong trình duyệt. e2e chính thức vẫn chạy bằng `@playwright/test` của repo.
   - **`/security-review`** (lệnh có sẵn): chạy trên PR có đụng auth, Gateway, tải tệp, dữ liệu người dùng. Phát hiện nào đụng auth/DB thì chuyển cho `kien-truc` xem.
7. Đẩy nhánh, mở draft PR, bật Auto-fix (app tự lo CI đỏ và bình luận; không tự `/loop` hay `gh` hỏi CI). **Xung đột với main không chắc có sự kiện báo**, nên luôn tự kiểm `gh pr view <số PR> --json mergeable` trước khi gộp (và sau mỗi PR khác vừa gộp); thấy `CONFLICTING` thì `git fetch origin main` rồi merge `FETCH_HEAD` vào nhánh (không rebase, không force-push), giải xung đột (nhật ký cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`: giữ cả hai dòng; nhật ký mới mỗi việc một tệp), kiểm lại, đẩy, rồi chờ CI chạy lại: `verify` phải xanh; `performance` không chặn merge, nhưng đỏ thì phải biết là nhiễu hay thật.
8. Ghi vào tệp nhật ký của việc này (`docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md`, không thêm dòng vào tệp cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`): việc gì, xung đột gì, số đo từng bước.
9. Kiểm lại `mergeable` (bước 7), rồi gộp (`gh pr ready` + `gh pr merge --merge`), rồi fast-forward nhánh làm việc và checkout gốc (`git merge --ff-only origin/main`).

**Không bao giờ** gộp nhánh của phiên khác khi người dùng chưa đồng ý rõ ràng.
