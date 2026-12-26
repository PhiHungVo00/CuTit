# Kiểm bố cục ở 4 bề rộng

Chạy từ thư mục gốc repo bằng PowerShell trên máy đã cài Chrome. Hai cờ chat giúp mở đúng màn `/tin-nhan` trên bản dựng thử.

```powershell
corepack pnpm build
$env:VITE_GATEWAY_URL="http://localhost:4000"
$env:VITE_CHAT_ENABLED="true"
$env:CHAT_ENABLED="true"
corepack pnpm --filter @vietlearning/host-shell build
corepack pnpm --filter @vietlearning/host-shell exec playwright test -c playwright.khung.config.ts
```

Bộ kiểm thử mở 10 màn ở 320×640, 390×844, 768×1024 và 1440×900. Ảnh của từng khung nhìn nằm trong `apps/host-shell/shots/khung/<rộng>/<tên>.png`.

Bộ kiểm thử phát hiện trang tràn ngang quá 1 px và lỗi JavaScript chưa được xử lý (`pageerror`) khi mở màn. Vẫn cần xem ảnh để phát hiện chữ bị cắt, nút quá nhỏ hoặc thành phần đè nhau. Màn Tin nhắn được chụp với tài khoản khách.
