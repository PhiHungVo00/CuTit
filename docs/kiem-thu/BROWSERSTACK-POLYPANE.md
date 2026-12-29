# BrowserStack (điện thoại thật) và Polypane (xem nhiều cỡ màn hình)

**Trạng thái: ĐÃ VIẾT CẤU HÌNH, CHƯA CHẠY THỬ trên thiết bị thật.**

## 1. BrowserStack: chạy bài kiểm nhanh trên điện thoại Android thật

### Lấy khóa
1. Đăng nhập BrowserStack, vào https://www.browserstack.com/accounts/settings.
2. Chép **Username** và **Access Key**.

Gói GitHub Student của chủ dự án: Automate Mobile, 1 luồng (chạy được một máy một lúc).

### Đặt khóa (PowerShell, chỉ cho cửa sổ đang mở)
```powershell
$env:BROWSERSTACK_USERNAME = "..."
$env:BROWSERSTACK_ACCESS_KEY = "..."
```
**Không ghi khóa vào tệp nào trong repo** (repo công khai). Đóng cửa sổ PowerShell là khóa mất.

### Chạy
```powershell
corepack pnpm install
corepack pnpm build
$env:VITE_GATEWAY_URL="http://localhost:4000"
corepack pnpm --filter @vietlearning/host-shell build
corepack pnpm --filter @vietlearning/host-shell e2e:browserstack
```
- **Lần chạy đầu**, `npx` sẽ tải SDK của BrowserStack về (`browserstack-node-sdk`, mã của bên thứ ba).
- `browserstackLocal: true` mở đường hầm để điện thoại ở xa truy cập app và Gateway trên máy mình (theo tài liệu BrowserStack; riêng địa chỉ `localhost` trên máy thật chưa được kiểm).
- Bài kiểm nằm ở `apps/host-shell/e2e-browserstack/smoke.spec.ts`: mở trang chủ, kiểm không có lỗi trang và không tràn ngang.
- **Đổi máy thử:** sửa mục `platforms` trong `apps/host-shell/browserstack.yml`.

### Chạy trên iPhone 15 (iOS 17, Safari)

Safari trên iOS truy cập app và Gateway qua `http://bs-local.com`, địa chỉ BrowserStack Local trỏ về máy chạy kiểm thử. Sau khi đặt khóa và build monorepo như trên, build lại app với địa chỉ Gateway dành cho iPhone rồi chạy bài kiểm.

```powershell
$env:VITE_GATEWAY_URL="http://bs-local.com:4000"
corepack pnpm --filter @vietlearning/host-shell build
corepack pnpm --filter @vietlearning/host-shell e2e:browserstack:ios
```

Để quay lại Android, đặt `$env:VITE_GATEWAY_URL="http://localhost:4000"`, build lại app bằng `corepack pnpm --filter @vietlearning/host-shell build` rồi chạy `e2e:browserstack` như trên.

### Giới hạn
- iPhone đã có cấu hình, **CHƯA chạy trên máy thật**.
- `http://bs-local.com` không phải ngữ cảnh an toàn, nên cách chạy này không kiểm được chế độ offline (service worker) và micro trên iPhone.
- Bộ e2e đầy đủ **không** chạy trên máy thật, vì dùng micro giả và nhiều trình duyệt cùng lúc.

## 2. Polypane (gói cá nhân): xem app ở nhiều cỡ màn hình

1. Chạy app: `corepack pnpm dev` (hoặc bản preview).
2. Mở địa chỉ localhost đó trong Polypane.
3. Tạo các khung rộng **320, 390, 768, 1440 px**.
4. Ở mỗi khung, kiểm:
   - Không tràn ngang (không phải kéo sang phải để thấy hết).
   - Nút đủ to để bấm.
   - Chữ không bị cắt.
   - Thanh tab không che nội dung.
5. Đối chiếu với [QUY-TAC-MOBILE.md](../thiet-ke/QUY-TAC-MOBILE.md).
