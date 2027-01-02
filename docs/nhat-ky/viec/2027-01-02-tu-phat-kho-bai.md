# Tự động phát kho bài đóng sẵn sau khi cập nhật máy chủ thử

- **Người/phiên agent:** Phiên agy (Gemini Helium High) — Phần A (chỉ đọc/sửa tệp, không chạy lệnh, không commit/push).
- **Mục tiêu:** Bổ sung đường tự động (`workflow_run`) cho `.github/workflows/phat-kho-bai.yml` để tự phát hành kho bài đóng sẵn lên máy chủ thử sau khi workflow `Cập nhật máy chủ thử` thực sự triển khai thành công trên `main`, giữ nguyên nút bấm tay `thu`/`ghi`.

## Đã thực hiện

- Thêm `deploy/azure/xet-tu-phat-kho-bai.mjs`:
  - Kiểm `GITHUB_OUTPUT`, `GITHUB_REPOSITORY`, `RUN_ID`, `RUN_ATTEMPT`, `GH_TOKEN`, `HEAD_REPO == GITHUB_REPOSITORY`, `HEAD_BRANCH == 'main'`, `RUN_CONCLUSION == 'success'`.
  - Gọi `gh api --paginate --slurp repos/<repo>/actions/runs/<run_id>/attempts/<run_attempt>/jobs?per_page=100`.
  - Chỉ xuất `chay=true` khi có đúng một job tên `Kiểm tra máy chủ sau triển khai` ở trạng thái `completed/success`. Lỗi API, JSON hỏng, thiếu `total_count` hoặc trùng tên job đều trả mã 1 (đỏ).
- Thêm `deploy/azure/tu-phat-kho-bai.mjs`:
  - Chạy trong một job duy nhất: gửi `kho-bai thu` qua SSH với cùng bộ tùy chọn bảo mật và `known_hosts` như đường bấm tay, ghi khóa tạm trong thư mục `0700`/tệp `0600` rồi xóa trong `finally` và khi gặp `SIGINT`/`SIGTERM`, không truyền `MAY_CHU_THU_SSH_KEY` cho tiến trình con.
  - Phân tích nghiêm ngặt `stdout` của `apps/gateway/src/tools/phat-kho-bai.ts`:
    - Đúng một dòng `Không có mục mới hoặc thay đổi cần phát hành.` (và không có `planHash:` hay dòng gần khớp `OK: chạy thử đạt`) → xanh, `da_ghi=false`, dừng không ghi.
    - Đúng một dòng khớp neo đầu-cuối `OK: chạy thử đạt. Sẵn sàng phát hành bản <N> với: ghi <base> <hash16>` (với `N === base + 1`, khớp `planHash:` và `Phiên bản gốc:` nếu có) → gửi đúng `kho-bai ghi <base> <hash16>`, thành công thì xuất `da_ghi=true` và `base_version=<base>`.
    - Mọi trường hợp khác (SSH hỏng, mã thoát khác 0, không nhận ra, nhiều dòng, mâu thuẫn, dòng gần khớp sai định dạng) → đỏ, `da_ghi=false`, dừng không ghi.
  - Tạo khối code Markdown trong `GITHUB_STEP_SUMMARY` với độ dài fence tự động tránh vỡ bởi dấu `` ` `` trong đầu ra.
- Cập nhật `.github/workflows/phat-kho-bai.yml`:
  - Thêm trigger `workflow_run` cho `workflows: [Cập nhật máy chủ thử]`, `types: [completed]`, `branches: [main]`.
  - Thêm job `xet-tu-dong` (`contents: read`, `actions: read`; không `secret`, không `environment`, không `concurrency`).
  - Thêm job `tu-phat-kho-bai` (`needs: xet-tu-dong`, chỉ chạy khi `chay == 'true'`; `environment: may-chu-thu`, `concurrency: cap-nhat-may-chu-thu`, `cancel-in-progress: false`; chạy `thu` + `ghi` trong cùng job, giữ bước kiểm manifest công khai `version == base_version + 1` khi `da_ghi == 'true'`).
  - Giữ nguyên nút bấm tay `phat-kho-bai` (`github.event_name == 'workflow_dispatch'`).
  - Không nội suy `${{ }}` trong `run:`; tái sử dụng SHA 40 ký tự đang ghim trong `cap-nhat-may-chu-thu.yml` cho `actions/checkout` và `actions/setup-node` cùng `CLOUDFLARED_VERSION`/`CLOUDFLARED_SHA256`.
- Mở rộng `apps/gateway/test/phat-kho-bai.test.mjs` để kiểm cấu trúc workflow mới và kiểm đơn vị `xet-tu-phat-kho-bai.mjs` + `tu-phat-kho-bai.mjs` (giả lập `gh`/`ssh`, không gọi mạng).
- Cập nhật `deploy/azure/README.md`.
- Không sửa `deploy/azure/cap-nhat-tu-github.sh`, `deploy/azure/xet-trien-khai.sh`, `AGENTS.md` hay tệp nào cài lên máy chủ.

## Tệp thay đổi

- `.github/workflows/phat-kho-bai.yml`
- `deploy/azure/xet-tu-phat-kho-bai.mjs`
- `deploy/azure/tu-phat-kho-bai.mjs`
- `apps/gateway/test/phat-kho-bai.test.mjs`
- `deploy/azure/README.md`
- `docs/nhat-ky/viec/2027-01-02-tu-phat-kho-bai.md`

## Kiểm tra / Chưa kiểm

- **Chưa chạy test/lệnh** trong phiên này theo yêu cầu ("Bạn KHÔNG chạy được lệnh: chỉ đọc và sửa tệp, người giao sẽ tự chạy test").
- Cần người giao chạy: `node --test apps/gateway/test/phat-kho-bai.test.mjs`.

## Rủi ro / Lưu ý

- `apps/gateway/src/tools/phat-kho-bai.ts` hiện trả về sớm với `Không có mục mới hoặc thay đổi cần phát hành.` ngay khi `changes.length === 0` (trước khi gọi `buildNextAudioMap`), nên hiện chưa có nhánh phát hành chỉ thêm `audioMap`. Nếu sau này công cụ hỗ trợ phát hành chỉ `audioMap` và in dòng `OK: chạy thử đạt. Sẵn sàng phát hành bản <N> với: ghi <base> <hash16>`, script `tu-phat-kho-bai.mjs` vẫn xử lý đúng vì không đòi `Thay thế`/`Thêm mới` > 0.
- Vì hai script mới nằm trong `deploy/azure/` và `deploy/azure/xet-trien-khai.sh` chỉ loại trừ chính nó (không loại trừ hai tệp `.mjs` này), lần gộp vào `main` đầu tiên có thể kích hoạt một lượt `Cập nhật máy chủ thử` (an toàn, không đổi mã máy chủ).
- Đường tự động chưa được chạy thật với GitHub Actions và máy chủ thử; sau khi gộp cần theo dõi lượt chạy đầu tiên (đặc biệt trường hợp `noChanges` và trường hợp có bản kho bài mới).
- `xet-tu-dong` kiểm `github.event.workflow_run.conclusion == 'success'`, `head_branch == 'main'`, `head_repository.full_name == github.repository` và không giới hạn `workflow_run.event == 'push'`, nên cả lượt `Cập nhật máy chủ thử` chạy tay trên `main` cũng kích hoạt tự phát kho bài nếu job `Kiểm tra máy chủ sau triển khai` thành công.

## Kiểm sau khi agy viết (phiên Claude, issue #685)
- Người viết: agy (Gemini Helium high, chế độ chỉ sửa tệp). Codex không sandbox bị chế độ tự động chặn; Sonnet trên agy hết lượt.
- Trên Windows: test phát kho bài và triển khai Azure 19 đạt, 11 bỏ qua (chỉ Linux); `apps/host-shell/scripts/*.test.mjs` 94/95 (một test cũ về `phat-hanh-rn.yml` hỏng do CRLF trên máy này, tệp không đổi).
- Chưa chạy thật: chưa có lượt tự phát kho bài hay tự dựng ứng viên nào; chờ lượt đầu sau khi gộp.
