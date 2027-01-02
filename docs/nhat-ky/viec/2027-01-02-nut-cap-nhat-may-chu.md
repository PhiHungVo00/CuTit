# Nhật ký việc: Nút bấm cập nhật máy chủ thử từ GitHub Actions

- **Ngày:** 2027-01-02
- **Issue:** #664
- **Người / phiên thực hiện:** Claude điều phối, agy (Gemini Helium) viết

## Việc đã làm
- Dọn `.github/workflows/dong-goi-gateway.yml`: bỏ bước ghép PR 119 (`PR_119_*`, `merge-tree`, `src-dong-goi`), đóng gói trực tiếp nhánh đang checkout, mở rộng `pull_request.paths` thêm `apps/gateway/scripts/pack-release.mjs` và `deploy/azure/**`, giữ nguyên các bước kiểm gói.
- Thêm `.github/workflows/cap-nhat-may-chu-thu.yml`: chỉ `workflow_dispatch`, `permissions: contents: read`, `concurrency` không hủy lượt đang chạy, chặn nhánh khác `refs/heads/main`, ghim SHA cho mọi action, 3 job tách biệt (`dong-goi`, `trien-khai` với `environment: may-chu-thu` và duy nhất secret `MAY_CHU_THU_SSH_KEY`, `kiem`), cài `cloudflared` `2026.12.2` kiểm SHA-256 (`758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2`).
- Thêm `deploy/azure/cap-nhat-tu-github.sh`: SSH forced command chạy qua `sudo -n` không tham số, `flock -n` + kiểm `pgrep`, đọc header giới hạn độ dài + đúng số byte + kiểm SHA-256, gọi `python3 -I "$CHECKER"` (`deploy/azure/kiem-goi.py`) trước khi giải nén, thử `loadConfig()` bằng user `becutit` (ẩn stdout/stderr), chạy `becutit-backup.service`, chặn `SIGPIPE`/`SIGHUP` trong bước 7–8 (`trap '' PIPE HUP`), sao lưu `gateway.env` và cập nhật `SENTRY_RELEASE` nếu có, chạy `update.sh` từ `file://` (ghi log vào `$TMP/update.log` rồi `cat` kèm `|| true`, các lệnh in dùng helper `|| true`) và khôi phục `gateway.env` + restart khi lỗi.
- Thêm `deploy/azure/kiem-goi.py`: kiểm tarball trước khi giải nén và liệt kê migration mới/thiếu; gom toàn bộ mục trước rồi giải đích từng thành phần kiểu `realpath` theo mọi symlink trong gói (chặn thoát gốc, đích tuyệt đối, trùng tên symlink khác đích, quá 40 bước) và từ chối mọi mục có tên chuẩn hóa `.release.sha256`.
- Thêm `deploy/azure/cai-khoa-github.sh` (idempotent): kiểm đúng 1 dòng khóa `ssh-ed25519`, tạo user hệ thống `becutit-deploy`, ghi `authorized_keys` thuộc root kèm `restrict,command="sudo -n /opt/becutit/cap-nhat-tu-github.sh"`, đòi có cả `cap-nhat-tu-github.sh` và `kiem-goi.py` cạnh bộ cài, cài `cap-nhat-tu-github.sh` (`root:root 0755`) và `kiem-goi.py` (`root:root 0644`), ghi `/etc/sudoers.d/91-becutit-deploy` kiểm bằng `visudo -cf` (`0440`), đưa `kiem-goi.py` vào lệnh gỡ bỏ, không sửa sshd hay user khác.
- Cập nhật `.github/workflows/dong-goi-gateway.yml`: sau bước kiểm gói, chạy `python3 -I deploy/azure/kiem-goi.py "out/gateway-${TAG}.tar.gz" /nonexistent` để CI kiểm trực tiếp gói thật.
- Cập nhật `.github/workflows/cap-nhat-may-chu-thu.yml`: nâng `timeout-minutes` của job `trien-khai` lên `30`.
- Cập nhật `deploy/azure/gateway.env.example`, `apps/gateway/test/azure-deploy.test.mjs` và `deploy/azure/README.md`: bỏ `PRIVATE_EVENTS_GROUP_ID` (Gateway không còn đọc; sự kiện mới lưu `group_id = null` và xét theo nhóm hợp lệ chung), cập nhật bảng/tổng số migration theo `_journal.json` (`38 migration`, `0000`–`0037`, thêm các dòng `0024`–`0037`, ghi chú xóa dữ liệu phá hủy ở `0025`).
- Thêm `deploy/azure/known_hosts` (1 dòng cho `becutit-thu`).
- Thêm `--no-same-permissions` vào lệnh `tar` giải nén trong `deploy/azure/update.sh`.
- Xóa tham chiếu cũ tới `.github/workflows/gateway-release.yml` trong `apps/gateway/scripts/pack-release.mjs` và `deploy/azure/README.md`.
- Thêm hướng dẫn bấm nút, lưu ý rollback không hoàn tác DB và cách thu hồi khóa trong `deploy/azure/README.md`.
- Thêm test tĩnh và test hành vi (Linux) trong `apps/gateway/test/azure-github-update.test.mjs`.

## Tệp thêm / sửa
- `.github/workflows/dong-goi-gateway.yml` (sửa)
- `.github/workflows/cap-nhat-may-chu-thu.yml` (mới)
- `deploy/azure/cap-nhat-tu-github.sh` (mới)
- `deploy/azure/cai-khoa-github.sh` (mới)
- `deploy/azure/kiem-goi.py` (mới)
- `deploy/azure/known_hosts` (mới)
- `deploy/azure/gateway.env.example` (sửa)
- `deploy/azure/update.sh` (sửa)
- `deploy/azure/README.md` (sửa)
- `apps/gateway/scripts/pack-release.mjs` (sửa)
- `apps/gateway/test/azure-deploy.test.mjs` (sửa)
- `apps/gateway/test/azure-github-update.test.mjs` (mới, đã bổ sung test chuỗi symlink thoát gốc, vòng lặp quá 40 bước và `.release.sha256`)
- `docs/nhat-ky/viec/2027-01-02-nut-cap-nhat-may-chu.md` (mới)

## Đã kiểm / chưa kiểm
- **Đã kiểm:** rà tĩnh từng tệp đã tạo/sửa theo đúng yêu cầu bảo mật (không có bí mật, không có IP máy chủ, khóa chỉ xuất hiện ở 1 bước `env:`, không `set -x`/`ssh -v`, SHA action khớp đúng).
- **Chưa kiểm (do phiên này chỉ sửa tệp, không chạy lệnh/test):** chưa chạy `node --test apps/gateway/test/azure-*.test.mjs`, chưa chạy `bash -n deploy/azure/*.sh`, chưa chạy `python3 -I -m py_compile deploy/azure/kiem-goi.py`, chưa dò toàn bộ repo tìm các nhắc tới cũ của `gateway-release.yml` ngoài các tệp đã đọc. Người điều phối cần chạy kiểm thử trên Linux để xác nhận cả test hành vi, `bash -n` và `kiem-goi.py`.
- **Chưa làm (ngoài phạm vi):** chưa commit, đẩy, mở PR, SSH vào máy chủ hay sửa secret/environment GitHub.
