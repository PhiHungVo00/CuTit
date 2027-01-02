# Tự động cập nhật máy chủ thử sau CI xanh trên main

- **Ngày:** 2027-01-02
- **Issue:** #671
- **Phiên thực hiện:** agy (chỉ sửa tệp trong worktree)
- **Phê duyệt:** chủ dự án đồng ý "cho tự động" (cập nhật máy chủ thử khi mã máy chủ đổi trên `main`).

## Làm gì

- Chuyển workflow `.github/workflows/cap-nhat-may-chu-thu.yml` sang vừa giữ `workflow_dispatch`, vừa tự chạy theo `workflow_run` (`workflows: [CI]`, `types: [completed]`, `branches: [main]`).
- Thêm job đầu tiên `xet` (không secret, không `environment`, quyền đọc `contents` và `deployments`, `fetch-depth: 0`) gọi `deploy/azure/xet-trien-khai.sh`:
  - `workflow_dispatch` luôn xuất `chay=true`.
  - `workflow_run` chỉ xét khi `head_sha == GITHUB_SHA` và trùng đỉnh `refs/heads/main` từ `git ls-remote origin refs/heads/main` (lượt cũ trả `chay=false`).
  - Tìm deployment thành công gần nhất của môi trường `may-chu-thu` qua `gh api` (bỏ qua deployment chỉ có trạng thái lỗi; không có bản ghi nào thì so `HEAD^1`; thiếu commit mốc trong lịch sử git thì trả `chay=true`; lỗi API làm job đỏ, không bỏ qua âm thầm).
  - Truyền giá trị event qua `env:`, không nội suy `${{ ... }}` trực tiếp vào `run:`.
  - Xuất `chay=true` khi có thay đổi trong `apps/gateway`, các gói `@vietlearning/*` phụ thuộc bắc cầu (`audio-dsp`, `content`, `contracts`, `prompts`, `shared`), các tệp cấu hình gốc monorepo đang tồn tại (`pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json`, `turbo.json`, `tsconfig.base.json`) và `deploy/azure`; ghi một dòng tóm tắt ngắn vào `GITHUB_STEP_SUMMARY`.
- Nối chuỗi `xet` → `dong-goi` (`needs.xet.outputs.chay == 'true'`) → `trien-khai` (`needs.dong-goi.result == 'success'`, `environment: may-chu-thu`) → `kiem` (`needs.trien-khai.result == 'success'`).
- Chuyển `concurrency` (`group: cap-nhat-may-chu-thu`, `cancel-in-progress: false`) từ cấp workflow xuống job `trien-khai` để các lượt CI đỏ hoặc bỏ qua không hủy lượt triển khai đang chờ.
- Giữ nguyên sao lưu, quay lui, kiểm sau triển khai, SHA ghim của các action, không thêm secret mới hay quyền ghi.
- Cập nhật test tĩnh và thêm test kiểm tra độ bao phủ phụ thuộc bắc cầu + test hành vi `xet-trien-khai.sh` (Linux) trong `apps/gateway/test/azure-github-update.test.mjs`.
- Cập nhật tài liệu `deploy/azure/README.md` và thêm một dòng vào bảng Actions trong `AGENTS.md`.

## Tệp đã sửa / thêm

- `.github/workflows/cap-nhat-may-chu-thu.yml` (sửa)
- `deploy/azure/xet-trien-khai.sh` (thêm)
- `apps/gateway/test/azure-github-update.test.mjs` (sửa)
- `deploy/azure/README.md` (sửa)
- `AGENTS.md` (sửa)
- `docs/nhat-ky/viec/2027-01-02-may-chu-thu-tu-cap-nhat.md` (thêm)

## Kiểm tra

- **Đã kiểm:** rà tĩnh toàn bộ tệp đã sửa/thêm, đối chiếu phụ thuộc bắc cầu của `apps/gateway` qua `package.json` (`audio-dsp`, `content`, `contracts`, `prompts`, `shared`) và xác nhận cả 5 tệp gốc monorepo đều tồn tại.
- **Chưa kiểm:** chưa chạy `node --test apps/gateway/test/azure-github-update.test.mjs` và chưa chạy test hành vi bash (môi trường Windows, các test hành vi của `xet-trien-khai.sh` chỉ chạy trên Linux; và phiên này chỉ được yêu cầu sửa tệp). Chưa chạy thật trên GitHub Actions sau khi gộp PR.
