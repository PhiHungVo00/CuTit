# Gateway trên máy ảo Azure (Ubuntu 24.04 + Cloudflare Tunnel)

Kế hoạch: `docs/superpowers/plans/2026-12-04-gateway-azure.md`. Thiết kế: `docs/superpowers/specs/2026-12-04-gateway-azure-design.md`.
Repo công khai: **không** ghi bí mật vào đâu trong repo. Bí mật chỉ nằm ở `/etc/becutit/gateway.env` trên máy ảo.

## Tệp
| Tệp | Việc |
|---|---|
| `bootstrap.sh` | Chạy một lần với sudo: user `becutit`, swap, tự cập nhật bảo mật, ufw chỉ SSH, Node 24, cloudflared, thư mục, tắt SSH mật khẩu, cài service + `update.sh` + `gen-secrets.sh` (/opt/becutit chỉ root ghi) |
| `becutit-gateway.service` | systemd, siết quyền, ghi chỉ ở `/var/lib/becutit` |
| `update.sh <tag>` | Tải Release, kiểm SHA-256, đổi `current`, restart, chờ `/healthz`; hỏng thì quay về bản cũ |
| `gen-secrets.sh` | Sinh 4 khóa vào `/etc/becutit/gateway.env` mà khóa không lọt vào log của sudo hay `ps`; chỉ điền khóa trống |
| `gateway.env.example` | Tên biến cho `/etc/becutit/gateway.env` |

## Thứ tự làm (ai làm gì)
1. **[Bạn] Azure:** Azure for Students; Budget $60 báo email 15/50/100%; tạo VM `Standard_B2ats_v2`, Ubuntu 24.04, vùng Southeast Asia (không được: East Asia, Japan East), đăng nhập bằng khóa SSH, NSG chỉ mở cổng 22 từ IP của bạn.
2. **[Bạn] Cài máy:** `scp -r deploy/azure <user>@<ip>:~/azure && ssh <user>@<ip> 'sudo bash ~/azure/bootstrap.sh'`. Kiểm: `node -v` ra v24, `sudo ufw status` chỉ OpenSSH.
3. **[Bạn] Tên miền + Cloudflare:** nhận tên miền (Student Pack), thêm vào Cloudflare Free, đổi nameserver, chờ Active. Zero Trust → Networks → Tunnels → tạo `becutit-gateway` → public hostname `api-thu.<tên miền>` → `http://127.0.0.1:4000`. Chạy lệnh cài có token **trên máy ảo**, không dán token vào chat.
4. **[Bạn] Neon:** tạo nhánh `thu-ha-tang` (bản thử) hoặc dùng `main` (bản thật); lấy chuỗi nối trực tiếp (không `-pooler`).
5. **[Bạn] Env:** `sudo cp /opt/becutit/gateway.env.example /etc/becutit/gateway.env && sudo chown becutit:becutit /etc/becutit/gateway.env && sudo chmod 600 /etc/becutit/gateway.env`, sinh 4 khóa bằng `sudo /opt/becutit/gen-secrets.sh` (đừng ghép khóa vào lệnh `sudo ...`: sudo ghi cả dòng lệnh vào `/var/log/auth.log`), rồi `sudo nano` điền phần còn lại. FCM: chép tệp JSON vào `/etc/becutit/fcm-service-account.json` (600). Gateway tự chạy migration khi mở.
6. **Release:** ở GitHub → Actions → "Gateway release" → Run workflow, nhập tag (ví dụ `thu-ha-tang-1`); hoặc đẩy tag `trien-khai-AAAAMMDD`. Dự phòng hết phút Actions: `node apps/gateway/scripts/pack-release.mjs <tag>` rồi tải 2 tệp trong `out/` lên Release thủ công.
7. **Chạy:** `sudo /opt/becutit/update.sh <tag>` (lần đầu sẽ start service). Kiểm: `curl https://api-thu.<tên miền>/healthz` ra `healthy`.

## Kiểm sau khi lên (bắt buộc, theo Review Focus của kế hoạch)
- **IP thật sau tunnel:** tạo tài khoản khách, `journalctl -u becutit-gateway -n 50`: IP không được là `127.0.0.1` (nếu là 127.0.0.1 thì mọi người chung hạn mức IP: báo lại để sửa đọc `CF-Connecting-IP`).
- **Cổng 4000 kín:** từ máy bạn, `Test-NetConnection <ip VM> -Port 4000` phải `False`.
- **Mail:** trên VM `timeout 10 openssl s_client -connect smtp.gmail.com:465 -brief </dev/null` có `CONNECTION ESTABLISHED`; rồi gửi thử OTP thật.
- **Đĩa bền / TTS ghi được:** gửi ảnh chat, `sudo systemctl restart becutit-gateway`, ảnh còn tải được; không có `EROFS`/`EACCES` trong log.
- **Neon CU-giờ:** sau 48 giờ xem Neon Console → Usage (xem "Chưa làm" bên dưới).

## Vận hành
- `/opt/becutit` (mã, `update.sh`, `gen-secrets.sh`) chỉ root ghi được; user `becutit` chỉ đọc. `update.sh` từ chối chạy nếu thư mục này bị đổi chủ hay mở quyền ghi: chạy lại `bootstrap.sh` để sửa.
- Log: `journalctl -u becutit-gateway -f`; tunnel: `systemctl status cloudflared`.
- **Rollback:** `sudo /opt/becutit/update.sh <tag cũ>`.
- **IP nhà đổi, SSH không vào được:** Azure Portal → VM → Networking → sửa luật inbound cổng 22 sang IP mới; khẩn cấp dùng "Run command" hoặc Serial Console.
- Đĩa VM không được sao lưu (chỉ Neon có dự phòng); ảnh chat/góp ý nằm trên đĩa.
- Hoàn tác bản thử: `sudo systemctl disable --now becutit-gateway cloudflared`, xóa tunnel, nhánh Neon, và VM (kèm đĩa + IP công khai để khỏi tính tiền).
- Đường lui: `render.yaml` (Render) vẫn còn.

## Chưa làm (cố ý, ngoài phạm vi "tối thiểu")
Task 1 của kế hoạch (cho Neon ngủ được: quét cuộc gọi 5 giây một lần giữ Neon thức, ước tính vượt 100 CU-giờ/tháng). Cần làm trước khi chạy thật nhiều ngày; việc code đụng DB, cần `kien-truc` rà.
