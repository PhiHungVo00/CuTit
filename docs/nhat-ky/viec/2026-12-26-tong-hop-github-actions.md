# Hai bản tổng hợp chạy bằng GitHub Actions (issue #409)

Người làm: phiên Claude điều phối (Remote Control); Codex CLI (gpt-6.2-sol, medium) viết. Chủ dự án đồng ý 26/12: chưa dùng n8n cho hai bản tổng hợp.

## Đã làm
- `tools/tong-hop/main.mjs` và test, `.github/workflows/tong-hop.yml` (08:07 giờ Việt Nam và chạy tay), ghi chú đầu `tools/n8n/README.md`.

## Đã kiểm
- `node --test tools/tong-hop/main.test.mjs`: 5/5 đạt.
- Chạy thật `main.mjs` với GitHub và becutit.me: in đủ hai bản, mã thoát 0.

## Chưa kiểm
- Chưa chạy trên GitHub Actions (lịch chỉ chạy sau khi gộp vào main).
