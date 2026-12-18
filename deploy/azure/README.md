# Gateway trên máy ảo Azure (Ubuntu 24.04 + Cloudflare Tunnel)

Kế hoạch: `docs/superpowers/plans/2026-12-04-gateway-azure.md`. Thiết kế: `docs/superpowers/specs/2026-12-04-gateway-azure-design.md`.
Repo công khai: **không** ghi bí mật vào đâu trong repo. Tên miền của dự án là `becutit.me`: bản thử dùng `api-thu.becutit.me`, bản thật dùng `api.becutit.me`; chỗ nào ghi `<tên miền>` thì thay bằng tên này. Giữ cấu hình thật trong `/etc/becutit/gateway.env` và tệp khóa FCM trong `/etc/becutit/` trên máy ảo. Tệp kết nối dùng cho migration và backup cũng phải nằm ngoài repo.

## Tệp
| Tệp | Việc |
|---|---|
| `bootstrap.sh` | Chạy một lần với sudo: user `becutit`, swap, tự cập nhật bảo mật, ufw chỉ SSH, Node 24, cloudflared, thư mục, tắt SSH mật khẩu, cài service + `update.sh` + `gen-secrets.sh` (/opt/becutit chỉ root ghi) |
| `becutit-gateway.service` | systemd, siết quyền, ghi chỉ ở `/var/lib/becutit` |
| `update.sh <tag>` | Tải Release, kiểm SHA-256, đổi `current`, restart, chờ `/healthz`; hỏng thì quay về bản cũ |
| `gen-secrets.sh` | Sinh 4 khóa vào `/etc/becutit/gateway.env` mà khóa không lọt vào log của sudo hay `ps`; chỉ điền khóa trống |
| `gateway.env.example` | Tên biến cho `/etc/becutit/gateway.env` |

## Thứ tự chủ dự án thực hiện

1. **Azure for Students.** Bật tài khoản, đặt Budget $60 với email ở 15/50/100%, rồi tạo VM Ubuntu 24.04 (`Standard_B2ats_v2` nếu gói và vùng cho phép). Dùng khóa SSH và đặt luật mạng Azure chỉ mở cổng 22 từ IP của bạn. Kiểm trong Azure Portal rằng Budget đã lưu và đăng nhập SSH được.
2. **Cài máy.** Chạy `scp -r deploy/azure <user>@<ip>:~/azure` rồi `ssh <user>@<ip> 'sudo bash ~/azure/bootstrap.sh'`. Trên VM, kiểm `node -v` ra v24, `sudo ufw status` chỉ cho OpenSSH và `systemctl is-enabled becutit-gateway` ra `enabled`.
3. **Tên miền và Cloudflare Tunnel.** Thêm tên miền vào Cloudflare, đổi nameserver ở nơi đăng ký và chờ trạng thái `Active`. Trong Zero Trust tạo tunnel và trỏ `api-thu.<tên miền>` đến `http://127.0.0.1:4000`. Chạy lệnh cài tunnel có token trên VM. Kiểm tunnel báo `Healthy` trong Cloudflare và `systemctl is-active cloudflared` ra `active`. Kiểm HTTPS sau khi Gateway chạy.
4. **Neon thử trước.** Tạo nhánh `thu-ha-tang`, ưu tiên dữ liệu giả cho lần chạy thử. Lấy chuỗi nối trực tiếp (host không có `-pooler`). Kiểm tên nhánh và host trong Neon Console trùng đích mà lệnh migration báo. Sao lưu, áp migration và kiểm đủ theo mục bên dưới. Chưa dùng chuỗi nối của DB chính ở bước này.
5. **R2 nếu dùng.** Tạo bucket riêng tư dành cho dữ liệu chạy thử và cấp khóa chỉ cho bucket đó. Nếu giữ `BLOB_PROVIDER=fs`, chuẩn bị sao lưu `/var/lib/becutit` phần có dữ liệu. Với R2, xác nhận tên bucket và quyền của khóa trong Cloudflare, rồi kiểm tải lên và đọc lại bằng Gateway sau khi chạy. Kho backup dùng quyền riêng với Gateway.
6. **Khóa và cấu hình.** Lần đầu, chạy `sudo install -m 0600 -o becutit -g becutit /opt/becutit/gateway.env.example /etc/becutit/gateway.env` khi tệp đích chưa có. Chạy `sudo /opt/becutit/gen-secrets.sh` và dùng `sudo nano /etc/becutit/gateway.env` để điền URL, khóa và cấu hình ở mục bên dưới. Với FCM, chép JSON vào `/etc/becutit/fcm-service-account.json`, chủ `becutit`, quyền `600`. Kiểm quyền bằng `sudo stat -c '%U %a %n' /etc/becutit/gateway.env` và kiểm tệp FCM tương tự nếu có. Giữ nguyên khóa đang dùng khi nâng cấp, nhất là `AUDIT_IP_SALT`. Tránh đưa khóa vào lệnh sudo, log hoặc chat.
7. **Tạo gói và chạy thử.** Trong GitHub Actions, chạy “Gateway release” từ mã đã rà và chọn tag mới, ví dụ `thu-ha-tang-1`. Có thể đóng gói trên Linux bằng `node apps/gateway/scripts/pack-release.mjs <tag>` và tải hai tệp trong `out/` lên Release. Trên VM chạy `sudo /opt/becutit/update.sh <tag>`. Kiểm HTTPS, ảnh Fluent và tạo tài khoản khách, ghi tiến độ rồi đọc lại. Thử các tính năng đã bật và đo Neon trong 48 giờ.
8. **Chuyển sang DB chính sau khi nghiệm thu thử.** Chuẩn bị tên miền `api.<tên miền>` và cấu hình/kho riêng cho môi trường thật. Kiểm đúng host DB chính, dừng luồng ghi trong cửa sổ bảo trì, sao lưu và thử khôi phục, rồi chạy migration từ đúng mã sẽ triển khai. Cập nhật `DATABASE_URL`, `PUBLIC_BASE_URL`, `CORS_ORIGIN` và thông tin kho đúng môi trường. Chạy bản phát hành và lặp lại kiểm HTTPS, DB và các tính năng đã bật trước khi mở cho người dùng.

## Migration và sao lưu

Tại mốc `origin/main` của lần đồng bộ này, Drizzle có **24 migration (`0000`–`0023`)**. DB trống chạy đủ 24. DB đã có đến `0012` cần các bước sau, kể cả khi các tính năng tương ứng đang tắt.

| Migration | Nội dung |
|---|---|
| `0013_content_authoring` | Bảng soạn nội dung |
| `0014_push_call_actions` | Dữ liệu thao tác trả lời/từ chối cuộc gọi từ thông báo |
| `0015_tts_station_last_used` | Thời điểm dùng gần nhất của trạm TTS |
| `0016_friend_challenges` | Thử thách bạn bè |
| `0017_private_events` | Sự kiện nhóm riêng |
| `0018_private_event_previews` | Bản xem trước sự kiện |
| `0019_push_opt_in` | Thêm `push_tokens.consent_id` để theo dõi lượt đồng ý nhận thông báo |
| `0020_friend_streak` | Chuỗi học cùng bạn |
| `0021_private_event_sharing` | Chia sẻ sự kiện nhóm riêng |
| `0022_profile_chibi` | Lưu mã phối chibi Hồ sơ và cho phép chọn chibi Hồ sơ khi chia sẻ sự kiện nhóm riêng |
| `0023_remove_tts_stations` | Xóa bảng trạm TTS `tts_stations`, đánh dấu việc TTS đang chờ hoặc đang chạy là thất bại, chặn tạo lại. Không hoàn tác được nếu không có bản sao lưu |

Khi `main` có thêm migration, đối chiếu `apps/gateway/drizzle/meta/_journal.json` để cập nhật bảng và tổng số.

- **Trước khi áp:** trên đúng nhánh đích, ghi lại mốc khôi phục Neon. Dùng `db:backup` với `pg_dump` tương thích, chuỗi trực tiếp qua `BACKUP_DATABASE_URL` và thư mục riêng qua `BACKUP_DIR`. Chép `.dump` và `.sha256` sang nơi lưu riêng, kiểm SHA-256 và thử khôi phục vào DB tạm. Sao lưu kho tệp cùng mốc với DB. Dùng checkout phù hợp với schema lúc sao lưu nếu cần đối chiếu chính xác số migration của bản khôi phục. Xem [hướng dẫn backup và khôi phục](../../docs/van-hanh/BACKUP.md).
- **Áp trước khi đổi bản chạy:** từ checkout đúng mã phát hành, đặt `NEON_DATABASE_URL` trong `~/.becutit/deploy.env` hoặc dùng biến môi trường có sẵn. Chạy `corepack pnpm --filter @vietlearning/gateway db:migrate:neon`, rồi `corepack pnpm --filter @vietlearning/gateway db:migrate:neon -- --check`. Kiểm đúng host/tên DB và `Migration đã áp: 24/24` ở mốc này. Lặp lại trên DB chính sau khi nhánh thử đạt.
- **Khi Gateway chạy:** `createDbProvider().get()` gọi migrator của Drizzle ở lần mở DB đầu tiên, chẳng hạn khi có yêu cầu dùng DB hoặc tác vụ nền chạy. `update.sh` kiểm `/healthz`, một endpoint có thể xanh trước khi DB mở. Kiểm bằng `--check` và một thao tác ghi/đọc thật. Đổi lại tag cũ chỉ khôi phục mã chạy. Việc phục hồi DB và tệp dùng quy trình backup riêng. [Mã mở DB](../../apps/gateway/src/db/client.ts) · [script migrate](../../apps/gateway/scripts/migrate-neon.ts)
- **Khi cần quay lui chibi Hồ sơ**, ưu tiên tắt `PRIVATE_EVENT_SHARING_ENABLED`. Nếu buộc hạ schema, chỉ dùng script khi journal trên DB kết thúc đúng tại `0021` và `0022` (DB đã lên `0023` thì script này không dùng được, phải khôi phục từ bản sao lưu), sau khi tắt chia sẻ, dừng ghi, sao lưu và kiểm bản sao. Hạ schema xóa mã phối và quyền chia sẻ chibi Hồ sơ V3, đồng thời giữ điểm, ảnh và quyền V2. [Script hạ 0022](../../apps/gateway/scripts/rollback-profile-chibi.sql)

## Cấu hình production

Dòng `TÊN_BIẾN=` trống lấy mặc định của Gateway. Các giá trị dưới đây là cờ hoặc mặc định công khai. Xem [mẫu Azure](gateway.env.example) và [mã kiểm cấu hình](../../apps/gateway/src/config.ts).

| Biến | Mặc định, điều kiện và hậu quả khi thiếu |
|---|---|
| `NODE_ENV`, `HOST`, `PORT`, `AUTH_REQUIRED` | Mẫu đặt `production`, `127.0.0.1`, `4000`, `true` để chỉ Tunnel truy cập cổng Gateway và giữ xác thực. |
| `JWT_SECRET`, `AUDIT_IP_SALT`, `AUTH_OTP_PEPPER`, `CHAT_BLOB_URL_SECRET` | Production cần ba khóa đầu. Khóa thứ tư bắt buộc khi bật chat như mẫu Azure. Mỗi khóa ít nhất 32 ký tự, dùng riêng. Thiếu khóa bắt buộc làm tiến trình dừng. |
| `DATABASE_URL`, `PUBLIC_BASE_URL`, `CORS_ORIGIN` | Azure cần `DATABASE_URL` trỏ Neon, vì bỏ trống thì mã rơi về PGlite trong thư mục gói; thư mục đó chỉ đọc trên VM. Đặt `PUBLIC_BASE_URL` theo hostname HTTPS để Gateway trả liên kết công khai đúng; khi thiếu, Gateway lấy gốc từ yêu cầu. Điền `CORS_ORIGIN` bằng danh sách nguồn của app cách nhau bằng dấu phẩy: web `https://<tên miền>`, app Android `https://localhost`, app iOS `capacitor://localhost`; mặc định chỉ có localhost và cấm `*`. |
| `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_SMTP_USER`, `MAIL_SMTP_PASS`, `GOOGLE_WEB_CLIENT_ID` | Mã mặc định mail `none`, mẫu Azure chọn `gmail-smtp`, nên cần user và mật khẩu ứng dụng Gmail để khởi động. `MAIL_FROM` mặc định lấy user. Nếu chưa thử OTP, đặt `MAIL_PROVIDER=none`; luồng cần gửi mail sẽ không gửi được. Không đặt `GOOGLE_WEB_CLIENT_ID` thì đăng nhập Google chưa hoạt động. |
| `GEMINI_API_KEY`, `LLM_CHAIN`, `STT_CHAIN`, `VISION_CHAIN` | Tùy chọn. Bỏ trống chuỗi thì dùng Gemini khi có khóa dùng được, nếu thiếu thì dùng bộ giả lập. Nếu tự đặt chuỗi, điền khóa của từng nguồn cần chạy. Tham khảo [chuỗi AI dự phòng](../../docs/van-hanh/AI-CHUOI-DU-PHONG.md). |
| `CONTENT_TTS_PROVIDER` | Tùy chọn. Bỏ trống thì dùng `gemini` cho nút tạo âm thanh khi có `GEMINI_API_KEY`, nếu thiếu thì `none`. `same` dùng `TTS_PROVIDER` của người học, mặc định `none`. Cấu hình `none` tắt tạo âm thanh soạn bài. |
| `CONTENT_AI_IMPORT_ENABLED`, `CONTENT_AI_IMPORT_TIMEOUT_MS` | Tùy chọn. Cờ mặc định bật nếu đặt `LLM_CHAIN` hoặc có `GEMINI_API_KEY`. Chuỗi phải có nguồn thật hoạt động để nhập được. `false` tắt, yêu cầu nhập AI nhận `503 ai_import_disabled`. Thời gian mặc định 90.000 ms mỗi đoạn tài liệu. |
| `BLOB_PROVIDER`, `BLOB_DIR`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Mẫu và Gateway mặc định `fs`, mẫu lưu vào `/var/lib/becutit/blobs`. Nếu chọn `r2`, thiếu một trong bốn biến R2 làm Gateway dừng. Kho dùng chung cho tệp góp ý, chat và nội dung. Đổi kho cần kế hoạch chép dữ liệu đang dùng. |
| `PUSH_PROVIDER`, `FCM_SERVICE_ACCOUNT_FILE` | Tùy chọn. Production mặc định `none`, dev/test `log`. Chọn `fcm` và bật chat để gửi thật. Thiếu tệp, tệp lỗi hoặc không đọc được thì Gateway chỉ ghi log. Android còn cần cấu hình Firebase và sự đồng ý của người dùng; migration `0019` thêm cột lưu lượt đồng ý. Xem [thiết lập FCM](../../docs/van-hanh/FCM-THIET-LAP.md). |
| `CHAT_ENABLED`, `CHAT_RATE_LIMIT_PER_MINUTE`, `CHAT_BLOB_TOTAL_CAP_MB` | Chat mặc định tắt ở production, bật ở dev/test. Mẫu Azure bật chat để thử; tắt thì `/ws` và các chức năng chat/gọi tắt. Mặc định 600 yêu cầu/phút, trần tệp 5.000 MB; mẫu Azure hạ trần tệp xuống 2.000 MB. |
| `DILIGENCE_ENABLED`, `FRIEND_CHALLENGES_ENABLED` | Cả hai mặc định tắt và mẫu Azure giữ tắt. Mỗi tính năng còn cần `CHAT_ENABLED=true`; thiếu cờ thì Chăm chỉ hoặc thử thách tương ứng chưa mở. |
| `PRIVATE_EVENTS_ENABLED`, `PRIVATE_EVENTS_GROUP_ID`, `PRIVATE_EVENT_SHARING_ENABLED` | Hai cờ mặc định tắt và mẫu giữ tắt. Thử sự kiện cần UUID nhóm đã chọn, chat, API quản trị và khóa MFA/JWT quản trị. Thiếu điều kiện thì tuyến sự kiện người học chưa mở. Chia sẻ cần bật thêm cờ chia sẻ. |
| `ADMIN_API_ENABLED`, `ADMIN_ORIGIN`, `ADMIN_MFA_KEY`, `ADMIN_JWT_SECRET`, `ADMIN_BLOB_URL_SECRET` | API quản trị mặc định tắt ở production và mẫu giữ tắt (`404`). Khi bật, chỉ nhận một nguồn, mặc định `http://localhost:5180`. Thiếu khóa MFA 32 byte hoặc JWT riêng ít nhất 32 ký tự thì API trả `503 admin_disabled`; thiếu khóa URL tệp riêng ít nhất 32 ký tự thì phần cấp/đọc URL tệp trả `503`. Hai giới hạn `ADMIN_API_RATE_LIMIT_PER_MINUTE` và `ADMIN_BLOB_RATE_LIMIT_PER_MINUTE` mặc định 120 và 60. |
| `TURN_PROVIDER` và khóa tương ứng | Tùy chọn, mặc định `none` nên chỉ có STUN. Chọn `cloudflare` cần `CF_TURN_KEY_ID` và `CF_TURN_API_TOKEN`; `hf` cần `HF_TOKEN`; `static` cần `TURN_STATIC_URLS`. Thiếu biến bắt buộc của phương án đã chọn thì cấu hình lỗi. Xem [thiết lập TURN](../../docs/van-hanh/TURN-THIET-LAP.md). |

## Kiểm gói trước khi đưa lên máy ảo

- Trên Linux, chạy `node --test apps/gateway/test/azure-*.test.mjs`. Các ca nâng cấp, quay lui dùng thư mục tạm và tệp cục bộ, không gọi systemd hay dịch vụ thật.
- Script đóng gói kiểm chỉ mục, ảnh và giấy phép Fluent ngay trong thư mục chờ nén. Khi thử gói giải nén, mở cả `/healthz` **và** `/media/fluent/Airplane`: lần lượt phải trả JSON có `status: healthy` và SVG với mã 200. Health không đọc ảnh nên không thể dùng riêng để nghiệm thu.
- Dùng tag mới cho gói mới. Nếu chạy lại đúng tag đang hoạt động, `update.sh` chỉ chấp nhận bản có cùng tệp kiểm SHA-256 đã lưu; nếu bản cũ thiếu dấu kiểm, hãy dùng tag mới. Cài lần đầu không đạt health thì không có `current`; nâng cấp không đạt thì `current` quay về bản cũ. Đó là quay lui mã chạy, không khôi phục DB hay tệp người dùng.

## Kiểm sau khi lên (bắt buộc, theo Review Focus của kế hoạch)
- **IP thật sau tunnel:** tạo tài khoản khách, `journalctl -u becutit-gateway -n 50`: IP không được là `127.0.0.1` (nếu là 127.0.0.1 thì mọi người chung hạn mức IP: báo lại để sửa đọc `CF-Connecting-IP`).
- **Cổng 4000 kín:** từ máy bạn, `Test-NetConnection <ip VM> -Port 4000` phải `False`.
- **Mail:** trên VM `timeout 10 openssl s_client -connect smtp.gmail.com:465 -brief </dev/null` có `CONNECTION ESTABLISHED`; rồi gửi thử OTP thật.
- **Đĩa bền / TTS ghi được:** gửi ảnh chat, `sudo systemctl restart becutit-gateway`, ảnh còn tải được; không có `EROFS`/`EACCES` trong log.
- **Neon CU-giờ:** sau 48 giờ xem Neon Console → Usage (xem lưu ý bên dưới).

## Vận hành
- `/opt/becutit` (mã, `update.sh`, `gen-secrets.sh`) chỉ root ghi được; user `becutit` chỉ đọc. `update.sh` từ chối chạy nếu thư mục này bị đổi chủ hay mở quyền ghi: chạy lại `bootstrap.sh` để sửa.
- Log: `journalctl -u becutit-gateway -f`; tunnel: `systemctl status cloudflared`.
- **Rollback:** `sudo /opt/becutit/update.sh <tag cũ>`.
- **IP nhà đổi, SSH không vào được:** Azure Portal → VM → Networking → sửa luật inbound cổng 22 sang IP mới; khẩn cấp dùng "Run command" hoặc Serial Console.
- VM chưa có bản sao tự động theo bộ script này. Với `fs`, sao lưu kho tệp trên đĩa VM; với `r2`, sao lưu và thử khôi phục kho riêng. Giữ cả âm thanh và ảnh dựng sẵn đang dùng.
- Hoàn tác bản thử: `sudo systemctl disable --now becutit-gateway cloudflared`, xóa tunnel, nhánh Neon, và VM (kèm đĩa + IP công khai để khỏi tính tiền).
- Đường lui: `render.yaml` (Render) vẫn còn.

## Kiểm mức dùng Neon
`main` đã xử lý việc vòng quét cuộc gọi 5 giây giữ Neon thức (#147). `CALL_SWEEP_EVERY_MS` vẫn là 5.000 ms khi bật chat, nhưng vòng lặp gọi `calls.sweepIfNeeded()`. Lần đầu kiểm tra để phục hồi trạng thái sau restart. Khi không còn cuộc gọi mở, hàm trả về trước khi mở DB. Một cuộc gọi mới bật lại cờ. [Vòng lặp trong app.ts](../../apps/gateway/src/app.ts#L382) · [Điều kiện trong calls.ts](../../apps/gateway/src/services/calls/calls.ts#L484)

Các việc dọn định kỳ vẫn có thể đánh thức DB. Khi bật quản trị với đủ khóa, hàng chờ nhập liệu cũng có thể truy vấn mỗi 2 giây. Mẫu Azure giữ quản trị tắt. Sau 48 giờ trên `thu-ha-tang`, xem Neon Console → Usage và kiểm mức CU-giờ; số đo cục bộ không xác nhận mức dùng thực tế.
