# Main đỏ: gói đầu vượt trần 3 byte (30/12/2026)

Phiên Claude "Đi thử app như người mới". Sau khi gộp PR 601, job "E2E bật cờ · Nhiệm vụ học" đỏ: gói đầu 73403 B, trần 73400 B (PR 601 thêm một chunk lười nên bảng nạp trước trong gói đầu dài hơn).

Sửa, không nâng trần:
- `apps/host-shell/vite.config.ts`: bảng nạp trước không kê lại `react-*.js` (index.html đã nạp trước cùng gói đầu).
- `apps/host-shell/src/routes.tsx`: hai đường `/cai-dat` dùng chung một hàm nạp.

Đã kiểm (cờ như CI): gói đầu 73358 B; host-shell 527/527, tsc sạch. Chưa thử trên điện thoại thật.
