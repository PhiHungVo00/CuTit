# Gateway trên máy ảo Azure (Ubuntu 24.04 + Cloudflare Tunnel)

Kế hoạch: `docs/superpowers/plans/2026-12-04-gateway-azure.md`. Thiết kế: `docs/superpowers/specs/2026-12-04-gateway-azure-design.md`.
Repo công khai: **không** ghi bí mật vào đâu trong repo. Tên miền của dự án là `becutit.me`: bản thử dùng `api-thu.becutit.me`, bản thật dùng `api.becutit.me`; chỗ nào ghi `<tên miền>` thì thay bằng tên này. Giữ cấu hình thật trong `/etc/becutit/gateway.env` và tệp khóa FCM trong `/etc/becutit/` trên máy ảo. Tệp kết nối dùng cho migration và backup cũng phải nằm ngoài repo.

## Tệp
| Tệp | Việc |
|---|---|
| `bootstrap.sh` | Chạy một lần với sudo: user `becutit`, swap, tự cập nhật bảo mật, ufw chỉ SSH, Node 24, cloudflared, thư mục, tắt SSH mật khẩu, cài service + `update.sh` + `gen-secrets.sh` (/opt/becutit chỉ root ghi) |
| `becutit-gateway.service` | systemd, siết quyền, ghi chỉ ở `/var/lib/becutit` |
| `update.sh <tag>` | Tải Release, kiểm SHA-256, đổi `current`, restart, chờ `/healthz`; hỏng thì quay về bản cũ |
| `cap-nhat-tu-github.sh` | Lệnh SSH bắt buộc (forced command) cho nút cập nhật từ GitHub Actions; gọi `kiem-goi.py` kiểm gói và migration, thử cấu hình bằng user `becutit`, sao lưu rồi mới gọi `update.sh` |
| `xet-trien-khai.sh` | Script do job `xet` của GitHub Actions gọi để quyết định có cần cập nhật máy chủ thử hay không |
| `xet-tu-phat-kho-bai.mjs` | Script do job `xet-tu-dong` của `phat-kho-bai.yml` gọi để kiểm qua GitHub API rằng job `Kiểm tra máy chủ sau triển khai` của lượt `Cập nhật máy chủ thử` vừa xong đã thành công |
| `tu-phat-kho-bai.mjs` | Script do job `tu-phat-kho-bai` của `phat-kho-bai.yml` gọi để chạy `kho-bai thu`, phân tích nghiêm ngặt đầu ra rồi tự chạy `kho-bai ghi` nếu sẵn sàng |
| `kiem-goi.py` | Bộ kiểm an toàn tarball (chạy với `python3 -I`) và liệt kê thay đổi migration trước khi giải nén |
| `cai-khoa-github.sh <pubkey>` | Chạy một lần bằng `sudo`: tạo user `becutit-deploy`, khóa `authorized_keys`, cài `cap-nhat-tu-github.sh`, `kiem-goi.py` và luật sudoers |
| `known_hosts` | Khóa công khai của máy chủ thử dùng cho bước SSH trong GitHub Actions (`HostKeyAlias=becutit-thu`) |
| `gen-secrets.sh` | Sinh 4 khóa vào `/etc/becutit/gateway.env` mà khóa không lọt vào log của sudo hay `ps`; chỉ điền khóa trống |
| `gateway.env.example` | Tên biến cho `/etc/becutit/gateway.env` |

## Thứ tự chủ dự án thực hiện

1. **Azure for Students.** Bật tài khoản, đặt Budget $60 với email ở 15/50/100%, rồi tạo VM Ubuntu 24.04 (`Standard_B2ats_v2` nếu gói và vùng cho phép). Dùng khóa SSH và đặt luật mạng Azure chỉ mở cổng 22 từ IP của bạn. Kiểm trong Azure Portal rằng Budget đã lưu và đăng nhập SSH được.
2. **Cài máy.** Chạy `scp -r deploy/azure <user>@<ip>:~/azure` rồi `ssh <user>@<ip> 'sudo bash ~/azure/bootstrap.sh'`. Trên VM, kiểm `node -v` ra v24, `sudo ufw status` chỉ cho OpenSSH và `systemctl is-enabled becutit-gateway` ra `enabled`.
3. **Tên miền và Cloudflare Tunnel.** Thêm tên miền vào Cloudflare, đổi nameserver ở nơi đăng ký và chờ trạng thái `Active`. Trong Zero Trust tạo tunnel và trỏ `api-thu.<tên miền>` đến `http://127.0.0.1:4000`. Chạy lệnh cài tunnel có token trên VM. Kiểm tunnel báo `Healthy` trong Cloudflare và `systemctl is-active cloudflared` ra `active`. Kiểm HTTPS sau khi Gateway chạy.
4. **Neon thử trước.** Tạo nhánh `thu-ha-tang`, ưu tiên dữ liệu giả cho lần chạy thử. Lấy chuỗi nối trực tiếp (host không có `-pooler`). Kiểm tên nhánh và host trong Neon Console trùng đích mà lệnh migration báo. Sao lưu, áp migration và kiểm đủ theo mục bên dưới. Chưa dùng chuỗi nối của DB chính ở bước này.
5. **R2 nếu dùng.** Tạo bucket riêng tư dành cho dữ liệu chạy thử và cấp khóa chỉ cho bucket đó. Nếu giữ `BLOB_PROVIDER=fs`, chuẩn bị sao lưu `/var/lib/becutit` phần có dữ liệu. Với R2, xác nhận tên bucket và quyền của khóa trong Cloudflare, rồi kiểm tải lên và đọc lại bằng Gateway sau khi chạy. Kho backup dùng quyền riêng với Gateway.
6. **Khóa và cấu hình.** Lần đầu, chạy `sudo install -m 0600 -o becutit -g becutit /opt/becutit/gateway.env.example /etc/becutit/gateway.env` khi tệp đích chưa có. Chạy `sudo /opt/becutit/gen-secrets.sh` và dùng `sudo nano /etc/becutit/gateway.env` để điền URL, khóa và cấu hình ở mục bên dưới. Với FCM, chép JSON vào `/etc/becutit/fcm-service-account.json`, chủ `becutit`, quyền `600`. Kiểm quyền bằng `sudo stat -c '%U %a %n' /etc/becutit/gateway.env` và kiểm tệp FCM tương tự nếu có. Giữ nguyên khóa đang dùng khi nâng cấp, nhất là `AUDIT_IP_SALT`. Tránh đưa khóa vào lệnh sudo, log hoặc chat.
7. **Tạo gói và chạy thử.** Trong GitHub Actions, chạy “Đóng gói Gateway” (`.github/workflows/dong-goi-gateway.yml`) từ mã đã rà và chọn tag mới, ví dụ `thu-ha-tang-1` (hoặc dùng nút “Cập nhật máy chủ thử” bên dưới cho máy chủ thử). Có thể đóng gói trên Linux bằng `node apps/gateway/scripts/pack-release.mjs <tag>` và tải hai tệp trong `out/` lên Release. Trên VM chạy `sudo /opt/becutit/update.sh <tag>`. Kiểm HTTPS, ảnh Fluent và tạo tài khoản khách, ghi tiến độ rồi đọc lại. Thử các tính năng đã bật và đo Neon trong 48 giờ.
8. **Chuyển sang DB chính sau khi nghiệm thu thử.** Chuẩn bị tên miền `api.<tên miền>` và cấu hình/kho riêng cho môi trường thật. Kiểm đúng host DB chính, dừng luồng ghi trong cửa sổ bảo trì, sao lưu và thử khôi phục, rồi chạy migration từ đúng mã sẽ triển khai. Cập nhật `DATABASE_URL`, `PUBLIC_BASE_URL`, `CORS_ORIGIN` và thông tin kho đúng môi trường. Chạy bản phát hành và lặp lại kiểm HTTPS, DB và các tính năng đã bật trước khi mở cho người dùng.

## Migration và sao lưu

Drizzle có **39 migration (`0000`–`0038`)**. DB trống chạy đủ 39. DB đã có đến `0012` cần các bước sau, kể cả khi các tính năng tương ứng đang tắt.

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
| `0024_verified_diligence_xp` | Thêm bảng `verified_xp_choices` và `verified_xp_runs` (lựa chọn và lượt nhận XP chăm chỉ đã xác minh) |
| `0025_tach_tai_khoan_quan_tri` | Tách tài khoản quản trị sang bảng `admin_accounts` (giữ nguyên `id` nhân sự có vai trò), xóa trigger `event_share_staff`/`event_share_preview` và các dòng nhân sự không có trong `admin_accounts`, đặt `NULL` tham chiếu nhân sự cũ, thu hồi `admin_sessions` đang mở và chuyển các khóa ngoại sang `admin_accounts`. **Có xóa dữ liệu phá hủy; cần sao lưu trước khi áp** |
| `0026_khoa_tai_khoan` | Thêm cột `locked_at`, `locked_reason`, `locked_by` (khóa ngoại sang `admin_accounts`) và ràng buộc `users_locked_ck` trên bảng `users` |
| `0027_su_kien_moi_nhom` | Cho phép `private_events.group_id` nhận `NULL` (sự kiện mọi nhóm) và cập nhật hàm trigger `revoke_private_event_sharing()` |
| `0028_admin_runtime_settings` | Thêm bảng singleton `admin_runtime_settings` lưu ghi đè cấu hình chạy (`id = 1`, `overrides` jsonb) |
| `0029_roleplay_culture_content` | Mở rộng ràng buộc `content_entries_kind_ck` thêm `roleplay_scenario` và `culture_card` |
| `0030_a6_a7_app_pages` | Mở rộng ràng buộc `content_entries_kind_ck` thêm `honorific_pair`, `dialect_entry` và `app_page` |
| `0031_placement_tone_sets` | Mở rộng ràng buộc `content_entries_kind_ck` thêm `placement_question` và `tone_set` |
| `0032_push_broadcasts_event_cancel` | Thêm bảng `push_broadcasts` và `push_broadcast_deliveries`; thêm cột thông báo hàng loạt trên `push_tokens`; thêm `cancelled_at`, `cancelled_reason` và trạng thái `cancelled` trên `private_events` |
| `0033_session_app_version` | Thêm cột `app_channel`, `app_build` vào `refresh_tokens` và `app_channel` vào `feedback_reports` |
| `0034_friend_suggestions` | Thêm bảng `friend_suggestion_dismissals` và cột `suggestible` (mặc định `true`) trên `social_profiles` |
| `0035_profile_notices` | Thêm bảng `profile_notices` (thông báo yêu cầu đổi/gỡ ảnh hoặc tên hồ sơ) |
| `0036_reports_targets_pitch_refs` | Mở rộng `chat_reports` thêm `target_type`, `target_field`, `call_id`, `target_info`; thêm `hidden_at` vào `push_broadcasts`; mở rộng `content_entries_kind_ck` thêm `pitch_reference` |
| `0037_find_by_name` | Thêm cột `findable_by_name` (mặc định `false`) trên `social_profiles` |
| `0038_admin_moderated_chat_message` | Cho phép trạng thái `moderated` khi quản trị gỡ tin nhắn được báo cáo |

Khi `main` có thêm migration, đối chiếu `apps/gateway/drizzle/meta/_journal.json` để cập nhật bảng và tổng số.

- **Trước khi áp:** trên đúng nhánh đích, ghi lại mốc khôi phục Neon. Dùng `db:backup` với `pg_dump` tương thích, chuỗi trực tiếp qua `BACKUP_DATABASE_URL` và thư mục riêng qua `BACKUP_DIR`. Chép `.dump` và `.sha256` sang nơi lưu riêng, kiểm SHA-256 và thử khôi phục vào DB tạm. Sao lưu kho tệp cùng mốc với DB. Dùng checkout phù hợp với schema lúc sao lưu nếu cần đối chiếu chính xác số migration của bản khôi phục. Xem [hướng dẫn backup và khôi phục](../../docs/van-hanh/BACKUP.md).
- **Áp trước khi đổi bản chạy:** từ checkout đúng mã phát hành, đặt `NEON_DATABASE_URL` trong `~/.becutit/deploy.env` hoặc dùng biến môi trường có sẵn. Chạy `corepack pnpm --filter @vietlearning/gateway db:migrate:neon`, rồi `corepack pnpm --filter @vietlearning/gateway db:migrate:neon -- --check`. Kiểm đúng host/tên DB và `Migration đã áp: 39/39` ở mốc này. Lặp lại trên DB chính sau khi nhánh thử đạt.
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
| `PRIVATE_EVENTS_ENABLED`, `PRIVATE_EVENT_SHARING_ENABLED` | Hai cờ mặc định tắt và mẫu giữ tắt. Thử sự kiện cần chat, API quản trị và khóa MFA/JWT quản trị; thiếu điều kiện thì tuyến sự kiện người học chưa mở. Không còn biến chọn nhóm cố định: sự kiện mới lưu `group_id = null` và người dùng tự xét theo nhóm hợp lệ chung (2–20 thành viên còn trong nhóm từ lúc phát hành). Chia sẻ cần bật thêm `PRIVATE_EVENT_SHARING_ENABLED`. |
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

## Nút bấm và tự động cập nhật máy chủ thử từ GitHub Actions

Cài khóa một lần trên máy chủ thử (từ thư mục chứa `cai-khoa-github.sh`, `cap-nhat-tu-github.sh`, `kiem-goi.py` và tệp khóa công khai `ssh-ed25519`):

```bash
sudo bash cai-khoa-github.sh <tệp khóa công khai>
```

Khi sửa bất kỳ tệp nào trong `cap-nhat-tu-github.sh`, `kiem-goi.py` hoặc `update.sh`, cần chép lại lên máy chủ thử: chạy lại `sudo bash cai-khoa-github.sh <tệp khóa công khai>` để cập nhật `cap-nhat-tu-github.sh` và `kiem-goi.py`. Lưu ý `cai-khoa-github.sh` **KHÔNG** cài `update.sh`, nên chép riêng bằng:

```bash
sudo install -m 0755 -o root -g root update.sh /opt/becutit/update.sh
```

Cách chạy:
- **Tự động (mặc định):** workflow **Cập nhật máy chủ thử** (`.github/workflows/cap-nhat-may-chu-thu.yml`) tự chạy sau khi **CI** xanh trên nhánh `main` (chỉ với sự kiện `push` từ chính repo) nếu có thay đổi trong mã máy chủ (`apps/gateway`, các gói `@vietlearning/*` phụ thuộc bắc cầu, tệp cấu hình gốc monorepo hoặc `deploy/azure`) so với deployment thành công gần nhất của environment `may-chu-thu` (nếu chưa có thì so `HEAD^1`). Các tệp không đưa lên máy chủ (`apps/gateway/test`, `packages/*/test`, `*.test.*`, mọi tệp `*.md` và chính `deploy/azure/xet-trien-khai.sh`) được bỏ qua khi xét thay đổi. Nếu `main` đã có commit mới hơn, lượt cũ tự bỏ qua.
- **Bấm tay (vẫn hoạt động):** vào GitHub → tab **Actions** → chọn **Cập nhật máy chủ thử** → **Run workflow**, giữ nhánh **`main`** rồi xác nhận (luôn chạy bất kể diff).
- Nếu environment `may-chu-thu` bật duyệt tay, duyệt job `trien-khai`.
- **Tạm dừng tự cập nhật:** vào GitHub → tab **Actions** → chọn **Cập nhật máy chủ thử** → nút **`...`** → **Disable workflow**.

Workflow này thực hiện 4 job:
1. **`xet`** (không dùng secret hay environment; quyền đọc `contents` và `deployments`): gọi `deploy/azure/xet-trien-khai.sh` để xuất `chay=true/false` (lỗi API làm job đỏ, không bỏ qua âm thầm).
2. **`dong-goi`** (không dùng secret; chỉ chạy khi `chay=true`): kiểm sớm `tools/van-hanh/kiem-may-chu.mjs`, đóng gói Gateway bằng `pack-release.mjs` với tag `thu-gh-<run_number>.<run_attempt>-<8 ký tự sha>`, kiểm tra nhanh và lưu artifact.
3. **`trien-khai`** (`environment: may-chu-thu`, `concurrency` đặt ở job này để lượt CI đỏ/bỏ qua không hủy lượt triển khai đang chờ): chỉ tải riêng `deploy/azure/known_hosts`, tải artifact, cài `cloudflared` `2026.12.2` đã kiểm SHA-256, gửi tiêu đề `<tag> <sha256> <size>` + dữ liệu gói qua SSH (`becutit-deploy@ssh.becutit.me`) tới forced command `/opt/becutit/cap-nhat-tu-github.sh`. Script trên máy chủ lần lượt: khóa chống chạy đồng thời (`flock -n`) và chặn khi có `update.sh`/`phat-hanh-`; kiểm tiêu đề, kích thước và SHA-256; kiểm tarball bằng `python3 -I /opt/becutit/kiem-goi.py` (chặn đường dẫn tuyệt đối, `..`, `.release.sha256`, bit setuid/setgid/sticky, symlink thoát gốc kể cả chuỗi symlink theo kiểu `realpath` hoặc quá 40 bước, mục dưới symlink, loại mục lạ, đòi đủ `dist/index.js` và `dist/config.js`); in migration mới/thiếu (đã làm sạch tên); thử `loadConfig()` bằng user `becutit` (ẩn toàn bộ stdout/stderr để tránh lộ bí mật ra log công khai); chạy `becutit-backup.service`; chặn `SIGPIPE`/`SIGHUP` trong bước 7–8, sao lưu `gateway.env` và cập nhật `SENTRY_RELEASE` nếu có; gọi `update.sh` (ghi log ra tệp tạm rồi `cat` không làm gãy script). Nếu `update.sh` thất bại, script khôi phục `gateway.env` từ bản sao lưu và khởi động lại `becutit-gateway`.
4. **`kiem`** (không dùng secret hay environment): chạy `node tools/van-hanh/kiem-may-chu.mjs`.

**Lưu ý quan trọng:** quay lui mã chạy (rollback) **KHÔNG** tự hoàn tác cơ sở dữ liệu (DB). Migration hỏng không tự lùi; cần khôi phục DB từ bản sao lưu theo hướng dẫn backup.

Thu hồi khóa triển khai GitHub:
```bash
sudo rm -f /etc/sudoers.d/91-becutit-deploy /opt/becutit/cap-nhat-tu-github.sh /opt/becutit/kiem-goi.py
sudo userdel becutit-deploy
sudo rm -rf /var/lib/becutit-deploy
```
Sau đó xóa secret `MAY_CHU_THU_SSH_KEY` trong GitHub (environment `may-chu-thu`).

## Tự động và nút bấm phát kho bài đóng sẵn lên máy chủ thử

Workflow **Phát kho bài đóng sẵn (máy chủ thử)** (`.github/workflows/phat-kho-bai.yml`) dùng chung khóa SSH, `known_hosts`, luật sudoers và forced command `/opt/becutit/cap-nhat-tu-github.sh` — **không** cấp thêm quyền mới.

Cài lại forced command một lần trên máy chủ thử để nhận thêm nhánh `kho-bai` (từ thư mục chứa script đã cập nhật):

```bash
sudo bash cai-khoa-github.sh <tệp khóa công khai>
```

(Hoặc chỉ chép đè script khi khóa/sudoers không đổi: `sudo install -m 0755 -o root -g root cap-nhat-tu-github.sh /opt/becutit/cap-nhat-tu-github.sh`.)

Cách dùng:
- **Tự động (mặc định):** sau khi workflow **Cập nhật máy chủ thử** hoàn thành thành công trên nhánh `main` (đúng repo), job **`xet-tu-dong`** (không secret, không environment, không nằm trong `concurrency` group; chỉ có quyền `contents: read` và `actions: read`) gọi `deploy/azure/xet-tu-phat-kho-bai.mjs` để kiểm qua GitHub API rằng job **`Kiểm tra máy chủ sau triển khai`** của đúng lượt/attempt đó đạt `completed/success`. Lượt bị bỏ qua triển khai sẽ **không** xếp hàng vào `cap-nhat-may-chu-thu`. Khi đủ điều kiện, job **`tu-phat-kho-bai`** (cùng `environment: may-chu-thu` và `concurrency: cap-nhat-may-chu-thu`) chạy `deploy/azure/tu-phat-kho-bai.mjs` trong một job duy nhất:
  1. Gửi `kho-bai thu` qua SSH.
  2. Nếu đúng một dòng `Không có mục mới hoặc thay đổi cần phát hành.` thì báo xanh và dừng (không ghi).
  3. Nếu đúng một dòng khớp neo đầu-cuối `OK: chạy thử đạt. Sẵn sàng phát hành bản <N> với: ghi <base> <hash16>` (kèm `N = base + 1` và khớp `planHash`/`Phiên bản gốc` nếu có) thì gửi đúng `kho-bai ghi <base> <hash16>`, rồi kiểm manifest công khai `https://api-thu.becutit.me/v1/content/manifest` đạt bản `base + 1`.
  4. Mọi trường hợp khác (SSH hỏng, mã thoát khác 0, đầu ra không nhận ra, nhiều dòng, mâu thuẫn) đều dừng đỏ và **không** ghi.
- **Bấm tay (giữ nguyên):**
  1. Vào GitHub → tab **Actions** → **Phát kho bài đóng sẵn (máy chủ thử)** → **Run workflow**, giữ nhánh **`main`**.
  2. Chạy chế độ **`thu`** trước (mặc định). Công cụ `dist/tools/phat-kho-bai.js` chạy bằng user `becutit` dưới sandbox chỉ đọc (`ProtectSystem=strict`, không `ReadWritePaths`), khóa `content_releases` + `content_entries`, rollback toàn bộ transaction và không ghi DB hay kho tệp.
  3. Mở **Summary** của lượt chạy để kiểm `base_version`, `planHash`, danh sách mục thay thế/thêm mới/bỏ qua và âm thanh thêm mới.
  4. Chạy lại workflow với **`mode = ghi`**, điền đúng **`base_version`** và **`plan_hash`** vừa kiểm. Script trên máy chủ tự chạy `becutit-backup.service` trước khi ghi, cấp `ReadWritePaths` chỉ khi `BLOB_PROVIDER=fs`, ghi bản phát hành + `admin_audit_log` (`actorKind = 'cli'`), khởi động lại `becutit-gateway` để nạp bản mới vào bộ nhớ RAM rồi kiểm `/healthz`. Sau đó workflow kiểm manifest công khai tại `https://api-thu.becutit.me/v1/content/manifest`.

Quy tắc an toàn:
- Từ chối nếu bản Gateway đang chạy thiếu `dist/tools/phat-kho-bai.js`, nếu có tiến trình cập nhật/phát hành khác đang chạy, hoặc nếu DB đang lệch so với bản phát hành mới nhất (có nội dung đã duyệt chưa phát hành).
- Chỉ thay mục khóa học (`CONTENT_KINDS`) có bản mới nhất là `approved`, `origin = 'seed'` và chưa có bản nào có `editedBy` khác null; bỏ qua mục do quản trị/AI sửa (`non_seed_origin`, `admin_edited`) hoặc có bản nháp mới hơn. Không bao giờ tự thêm hay thay nội dung người học (`LEARNER_CONTENT_KINDS`, kể cả `app_page`): khác bản đóng sẵn hoặc chưa có trong DB thì ghi nhận bỏ qua với lý do `needs_review`. Không bao giờ xóa hay ngừng dùng mục nào.
- Nếu công cụ trả mã thoát `3` (đã commit nhưng kiểm sau commit thất bại) ở chế độ `ghi`, script trên máy chủ vẫn khởi động lại `becutit-gateway` và kiểm `/healthz`, rồi thoát `1` kèm cảnh báo rằng nội dung **ĐÃ** được ghi vào DB.
- Giữ nguyên mọi cặp khóa/giá trị cũ trong `audioMap`; thiếu âm thanh cho văn bản mới thì hủy và liệt kê nhóm + văn bản.

## Kiểm mức dùng Neon
`main` đã xử lý việc vòng quét cuộc gọi 5 giây giữ Neon thức (#147). `CALL_SWEEP_EVERY_MS` vẫn là 5.000 ms khi bật chat, nhưng vòng lặp gọi `calls.sweepIfNeeded()`. Lần đầu kiểm tra để phục hồi trạng thái sau restart. Khi không còn cuộc gọi mở, hàm trả về trước khi mở DB. Một cuộc gọi mới bật lại cờ. [Vòng lặp trong app.ts](../../apps/gateway/src/app.ts#L382) · [Điều kiện trong calls.ts](../../apps/gateway/src/services/calls/calls.ts#L484)

Các việc dọn định kỳ vẫn có thể đánh thức DB. Khi bật quản trị với đủ khóa, hàng chờ nhập liệu cũng có thể truy vấn mỗi 2 giây. Mẫu Azure giữ quản trị tắt. Sau 48 giờ trên `thu-ha-tang`, xem Neon Console → Usage và kiểm mức CU-giờ; số đo cục bộ không xác nhận mức dùng thực tế.
