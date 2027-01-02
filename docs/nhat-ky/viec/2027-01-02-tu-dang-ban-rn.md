# Nhật ký: Tự đăng bản APK React Native sau khi dựng ứng viên

- **Ngày:** 2027-01-02
- **Issue liên quan:** #688
- **Nhánh:** `claude/project-thread-m34sby`
- **Người / phiên:** Gemini Helium (High) — chỉ sửa tệp trong worktree, không commit/push/chạy lệnh.

## Mục tiêu

Chủ dự án quyết định "từ nay tự đăng luôn" bản APK React Native: sau khi `chuan-bi-phat-hanh-rn.yml` dựng xong ứng viên đã ký (đủ cổng) thì tự gọi `phat-hanh-rn.yml` để phát hành, không chờ người thử trên máy thật. Đường tự động ghi rõ **Chưa thử trên máy thật**; đường bấm tay giữ nguyên xác nhận `da_thu_cai_de_may_that=true` và câu chữ cũ.

## Đã thực hiện

1. **Test trước (TDD):**
   - `apps/host-shell/scripts/rn-release-workflows.test.mjs`: cập nhật khẳng định cho `workflow_call` (không có `da_thu_cai_de_may_that`), `workflow_dispatch` (không có `tu_dong`), không dùng `github.event_name`, giữ phép kiểm shell đường tay, concurrency riêng, cảnh báo thiếu App, bước GitHub App tùy chọn ghim SHA v3.5.0 với `client-id`, `private-key`, `permission-contents: write`, `permission-pull-requests: write`.
   - `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs`: thêm test cho draft release báo đỏ (không tự xóa), tag thiếu ứng viên hoặc lệch commit báo đỏ (không tự xóa), tag annotated khớp commit ứng viên dùng lại `candidateRunId`, Release không draft thiếu biên nhận dùng lại `candidateRunId` (hoặc skip trống nếu hết hạn), ứng viên sai phiên bản không được dùng lại, kiểm job `tu-dang` (`!cancelled()`, `vars.PHAT_HANH_BAT == 'true'`, `verified == 'true'`, `secrets: inherit`, quyền tối thiểu, vẫn cấm `da_thu_cai_de_may_that=true`).
   - `apps/host-shell/scripts/rn-release-gate.test.mjs`: test `buildComparePrUrl` và `buildReceiptPrBody` cho cả đường tay (giữ câu chữ cũ) và đường tự động (`Chưa thử trên máy thật`, bỏ "Không tự gộp").
2. **Script:**
   - `apps/host-shell/scripts/rn-release-gate.mjs`: tách `buildReceiptPrBody`, thêm cờ `--tu-dong` cho `compare-url` và lệnh `pr-body` để dùng chung giữa link mở PR và bước mở PR bằng GitHub App. Không thêm trường mới vào `rn-release.json`.
   - `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs`: cập nhật `findExistingReleaseOrTag` (kiểm trùng release, dereference annotated tag), sắp xếp artifact còn hạn theo `id` giảm dần, sửa `evaluatePlan` cho trạng thái dở (draft/tag lệch báo đỏ không tự xóa; tag khớp hoặc release không draft chưa cập nhật biên nhận + còn ứng viên thì xuất `candidateRunId`), xuất `candidate_run_id` ở lệnh `xet`, sửa chữ `formatCandidateSummary` và comment đầu tệp.
3. **Workflow:**
   - `.github/workflows/phat-hanh-rn.yml`: thêm `on.workflow_call` (`candidate_run_id`, `tu_dong`), không thêm `tu_dong` vào `workflow_dispatch`; phân biệt bằng `inputs.tu_dong` (không dùng `github.event_name`); giữ nguyên mọi cổng (`verify-run`, `apksigner`, `aapt2`, tổ tiên `main`, live version, Release bất biến, `environment: phat-hanh`); ghi `Chưa thử trên máy thật` ở Release notes, `GITHUB_STEP_SUMMARY` và PR body cho đường tự động; in `::warning::` và cảnh báo rõ khi chưa cấu hình App; thêm bước tùy chọn `actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e # v3.5.0` dùng `client-id` (`vars.RN_BIEN_NHAN_CLIENT_ID`) và `private-key` (`secrets.RN_BIEN_NHAN_APP_KEY`) chỉ khi `inputs.tu_dong == true`, `needs_pr == 'true'` và có client ID, mở PR (nếu chưa có) và bật `gh pr merge --auto --merge`.
   - `.github/workflows/chuan-bi-phat-hanh-rn.yml`: thêm `candidate_run_id` ở output `xet`, thêm `outputs` (`ket_qua`, `candidate_run_id`, `verified`) ở `dung-ung-vien`, thêm job `tu-dang` gọi `uses: ./.github/workflows/phat-hanh-rn.yml` có `!cancelled()`, công tắc `vars.PHAT_HANH_BAT == 'true'`, quyền `actions: read` + `contents: write`, `secrets: inherit`, truyền `tu_dong: true`, không đặt `da_thu_cai_de_may_that`.
4. **Tài liệu:**
   - `AGENTS.md`: cập nhật bảng "Việc GitHub Actions làm được thì để Actions làm" mục 5.
   - `docs/van-hanh/PHAT-HANH-RN.md`: cập nhật mục 5–6 và thêm mục 7 hướng dẫn cấu hình tùy chọn GitHub App (cài chỉ trên repo `CuTit`, quyền Contents + Pull requests, `RN_BIEN_NHAN_CLIENT_ID`, secret `RN_BIEN_NHAN_APP_KEY` trong environment `phat-hanh`, rủi ro).

## Lưu ý chọn `client-id` thay cho `app-id`

Theo README/action.yml của `actions/create-github-app-token` v3 (3.1.0+ đến v3.5.0), tham số `app-id` đã bị đánh dấu deprecated và khuyến nghị đổi sang `client-id`. Vì vậy workflow dùng `client-id` kèm biến repo `vars.RN_BIEN_NHAN_CLIENT_ID` (thay cho `RN_BIEN_NHAN_APP_ID`), và giữ secret `secrets.RN_BIEN_NHAN_APP_KEY` trong environment `phat-hanh`.

## Đã kiểm / chưa kiểm

- Phiên Claude Code (máy chủ dự án) rà diff, thêm `!cancelled()` cho job `phat-hanh`, sửa đọc workflow CRLF trong test.
- `node --test "apps/host-shell/scripts/**/*.test.mjs"`: 94/94 đạt.
- Codex không sandbox bị chế độ tự động chặn; agy (chỉ sửa tệp) viết mã.
- Chưa kiểm: lượt chạy thật trên GitHub (`workflow_call`, secret environment qua `secrets: inherit`, GitHub App); chưa chạy actionlint; **chưa phát hành thật** bản nào.
- Chưa có GitHub App: Release tự đăng, nhưng trang tải/thông báo cập nhật chỉ đổi khi PR biên nhận được gộp.

## Sửa sau rà code (2027-01-03)

- `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs` & `chuan-bi-phat-hanh-rn.test.mjs`: chặn dùng lại ứng viên cũ hơn `main` nếu `compare` đổi mã app/`files >= 300`/status lệch (không gọi `compare` khi trùng SHA); không đụng Release tay (thiếu `Chưa thử trên máy thật`); lọc ứng viên theo `headSha` cho cả Release tự động (`target_commitish` 40 hex) và tag (`targetSha`); bỏ qua khi đã có Release tự động + nhánh `phat-hanh/rn-v<version>` mà chưa cấu hình App (`appConfigured` qua env `APP_CONFIGURED`); sửa tiêu đề tóm tắt `xet` khi dùng lại ứng viên (`formatPlanSummary`); ghi rõ giới hạn `contents: read` với Release draft.
- `.github/workflows/chuan-bi-phat-hanh-rn.yml`: truyền `APP_CONFIGURED: ${{ vars.RN_BIEN_NHAN_CLIENT_ID != '' }}` cho bước `xet`.
- `.github/workflows/phat-hanh-rn.yml` & `apps/host-shell/scripts/rn-release-workflows.test.mjs`: kiểm `gh pr list --state all` trước khi mở PR bằng App — nếu có PR `CLOSED` và không có `OPEN` thì cảnh báo, ghi summary và `exit 0` (không mở lại, không bật tự gộp).
- `docs/van-hanh/TU-DONG-PHAT-HANH.md` & `docs/van-hanh/PHAT-HANH-RN.md`: bổ sung ghi chú `PHAT_HANH_BAT`, chặn bản bằng cách đóng PR biên nhận, và yêu cầu nâng phiên bản khi ứng viên cũ hơn `main`.
- Chưa kiểm: phiên chỉ đọc/sửa tệp nên **chưa chạy** `node --test` hay actionlint.
