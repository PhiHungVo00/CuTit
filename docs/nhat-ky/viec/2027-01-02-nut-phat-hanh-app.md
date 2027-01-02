# Nút phát hành và tự kiểm sau phát hành RN Android

- Issue nhận việc: #678
- Chủ dự án duyệt: "làm đi" (02/01/2027)
- Người viết: agy (Gemini Helium high)
- Phạm vi: chuyển phần đuôi thủ công của phát hành React Native Android thành hai nút GitHub Actions, không đổi cài đặt repo, không thêm secret/token, không dùng khóa ký, không đụng `apps/landing/legacy-apk-release.json`.

## Tệp đã thêm / sửa

- `.github/workflows/phat-hanh-rn.yml`: workflow bấm tay `workflow_dispatch` trên `main` với hai đầu vào `candidate_run_id` (chữ số) và `da_thu_cai_de_may_that` (boolean, mặc định `false`, bắt buộc `true`).
  - Job `kiem` (`actions: read`, `contents: read`): kiểm run thuộc `mobile-rn-release.yml` (`workflow_dispatch`, `main`, `success`), tải `rn-signed-candidate-<version>`, kiểm APK bằng `apksigner`/`aapt2`, kiểm `sourceCommit` là tổ tiên `origin/main`, kiểm build cao hơn cả `apk` và `rn` trên `https://becutit.me/apk/app-versions.json` (hỗ trợ resume nếu cùng bản đã phát hành khớp SHA-256).
  - Job `phat-hanh` (`environment: phat-hanh`, `contents: write`): tạo GitHub Release bất biến `rn-v<version>` theo thứ tự `draft → upload APK → publish` (tồn tại sẵn và khớp SHA-256 thì tiếp tục, khác thì dừng), sinh `apps/landing/rn-release.json`, đẩy nhánh `phat-hanh/rn-v<version>` chỉ chứa thay đổi đó, ghi link mở PR một cú nhấp (`quick_pull=1`) vào step summary.
  - Mọi action bên thứ ba ghim bằng SHA commit 40 ký tự (dùng lại đúng các SHA đã ghim trong `cap-nhat-may-chu-thu.yml`). Không nội suy `${{ ... }}` trực tiếp trong `run:`.
- `.github/workflows/kiem-phat-hanh-rn.yml`: workflow chỉ đọc (`contents: read`), chạy sau `workflow_run` của `Phát hành` (`completed`, `success`, `main`) và `workflow_dispatch`.
- `apps/host-shell/scripts/rn-release-gate.mjs` và `rn-release-gate.test.mjs`: logic cổng kiểm, tạo biên nhận đúng schema `apps/landing/rn-release.json`, kiểm Release bất biến, kiểm resume, tạo link compare PR; dùng lại `versionToBuild`, `validateReleasePair`, `verifyImmutableRelease`.
- `apps/host-shell/scripts/kiem-phat-hanh-rn.mjs` và `kiem-phat-hanh-rn.test.mjs`: đối chiếu `app-versions.json`, `rn-release.json`, trang `/tai-apk`, endpoint Gateway `/v1/app/version` (kênh `rn` và `apk`, chờ tối đa ~7,5 phút theo timer 5 phút + TTL 1 phút của `dong-bo-phien-ban.mjs`) và tải stream APK kiểm kích thước + SHA-256.
- `apps/host-shell/scripts/rn-release-workflows.test.mjs`: test tĩnh kiểm ghim SHA, cấm nội suy `${{}}` trong `run:`, quyền tối thiểu, quy trình Release bất biến, cấm tự tạo/gộp PR và cấm đụng `legacy-apk-release.json`.
- `docs/van-hanh/PHAT-HANH-RN.md`: thêm mục 5 mô tả hai nút và giữ cổng thử cài đè trên máy thật do người thật xác nhận.
- `AGENTS.md`: thêm một dòng vào bảng GitHub Actions.

## Trạng thái kiểm tra

- **Đã viết mã và test**, chưa chạy được lệnh shell trong worktree này vì chính sách môi trường chặn thực thi lệnh (`run_command` bị từ chối).
- Cần chạy trên máy có quyền hoặc trong CI của PR: `node --test "apps/host-shell/scripts/**/*.test.mjs"` (nằm sẵn trong `pnpm --filter @vietlearning/host-shell test` và job `core` của `ci.yml`).
- Chưa chạy thử thật `phat-hanh-rn.yml` (cần chủ dự án chủ động bấm trên `main` cho lượt phát hành kế tiếp) và `kiem-phat-hanh-rn.yml`.

## Kiểm sau khi agy viết (phiên Claude)
- `node --test apps/host-shell/scripts/*.test.mjs`: 86/86 (đã sửa một test thiếu `replaceAll`).
- `node apps/host-shell/scripts/kiem-phat-hanh-rn.mjs` chạy thật (chỉ đọc) với bản 1.1.0 đang công khai: 5/5 ĐẠT.
- Chưa chạy `phat-hanh-rn.yml` (không phát hành để thử).
