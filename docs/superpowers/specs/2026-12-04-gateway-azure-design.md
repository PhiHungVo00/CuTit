# Thiết kế: chuyển Gateway từ Render free sang máy ảo Azure for Students (+ tên miền + Cloudflare Tunnel)

> Ngày: 04/12/2026 · Trạng thái: ĐÃ DUYỆT (04/12, giữ điều kiện chờ Task 15–19) · Phiên lập kế hoạch (Opus)
> Sửa đổi kế hoạch: `docs/superpowers/plans/2026-12-02-trien-khai-do-an.md` (Neon + Render + Pages). Sau khi duyệt, kế hoạch đó được viết lại theo spec này (skill `superpowers:writing-plans`).
> Nguồn số liệu: chỉ lấy từ trang chính thức, tra ngày 03–04/12/2026 (danh sách ở cuối). Chỗ nào chưa kiểm được ghi **[chưa kiểm]**.

## 1. Mục đích và lý do

Người dùng (03–04/12/2026) muốn bỏ Render free cho Gateway. Ba vấn đề của Render free đều do **cái máy**, không phải do tên miền:
1. Ngủ sau 15 phút, đánh thức mất khoảng 1 phút. App mở lần đầu bị chậm hoặc lỗi.
2. Đĩa tạm: ảnh và giọng nói trong chat, tệp góp ý mất sau mỗi lần khởi động lại.
3. 512 MB RAM: không chạy nổi trạm dựng âm thanh VieNeu.

**Phạm vi (người dùng chốt 04/12):** Gateway chỉ cần chạy **tới lúc chấm đồ án**. Không làm SaaS thương mại (bộ nhớ 02/12: đồ án, bỏ Google Play). Vì vậy dùng tín dụng sinh viên là đủ, không cần gói free vĩnh viễn.

**Mốc thời gian (người dùng chốt 04/12):**
- Gateway chạy thật trên mạng **khoảng 09/12/2026**.
- Chấm đồ án **khoảng 31/12/2026**.
- Cửa sổ chạy khoảng 3–4 tuần, nằm gọn trong 12 tháng free và trong 1 năm của tên miền. Chi phí đĩa + IP trong khoảng đó nhỏ so với $100 [ước tính; người dùng xem giá thật lúc tạo máy].

**Người quản lý máy:** chỉ một mình người dùng (một khóa SSH).

**Mail OTP:** BẬT trong đợt này (`MAIL_PROVIDER=gmail-smtp`, người dùng chốt 04/12).

**Giữ điều kiện đã chốt 02/12 (người dùng xác nhận lại 04/12):** chỉ **triển khai thật một lần**, sau khi Dự án 4 Task 15–19 đã gộp vào `main`. Ngày 09/12 là mốc mong muốn, không phải mốc cứng: nếu Task 15–19 chưa xong thì lùi lần lên mạng tới khi xong (vẫn trước 31/12).

Để không mất thời gian chờ, phần **chuẩn bị hạ tầng** làm song song với Task 15–19, vì không đụng code của chúng:
- việc code mục 5.1;
- đăng ký Azure, nhận tên miền, chuyển nameserver;
- `bootstrap.sh`, systemd, tunnel, workflow Release.

Trong lúc chờ, máy ảo **chỉ chạy bản thử**:
- DB là một **nhánh Neon riêng** (`thu-ha-tang`), không phải nhánh `main`;
- dùng hostname tạm (ví dụ `api-thu.<tên miền>`), không phát cho ai;
- chỉ để kiểm máy, tunnel, IP thật, SSE, WebSocket, mail.

Khi Task 15–19 xong: xóa nhánh thử, trỏ `DATABASE_URL` sang `main`, đổi hostname thành `api.<tên miền>`, triển khai tag mốc, rồi build web và APK.

## 2. Mục tiêu / Không làm / Thất bại dù vẫn chạy

**Mục tiêu**
- Gateway chạy 24/7, không ngủ, địa chỉ HTTPS cố định `https://api.<tên miền>`.
- Ảnh/giọng chat và tệp góp ý nằm trên đĩa bền của máy ảo.
- Không tốn tiền thật: chỉ dùng phần miễn phí 12 tháng và tín dụng $100 của Azure for Students; tên miền miễn phí 1 năm của GitHub Student Pack.
- Giữ nguyên Neon (DB) và Cloudflare Pages (web).
- Giữ quy tắc D6: chỉ triển khai thủ công, từ tag đã kiểm.

**Không làm**
- Không chạy VieNeu trên server (máy free chỉ 1 GiB RAM). Trạm dựng âm thanh vẫn ở máy nhóm, như thiết kế dự án 5.
- Không viết `BLOB_PROVIDER=r2` ở đợt này (đĩa máy ảo đã bền).
- Không chạy nhiều bản Gateway, không Docker/Kubernetes.
- Không đổi Postgres sang Azure Database (Neon đang dùng tốt).

**Thất bại dù vẫn chạy**
- Tín dụng $100 cạn trước buổi chấm, vì Azure **khóa cả gói** khi hết tín dụng, kéo Gateway sập.
- Neon hết 100 CU-giờ/tháng giữa tháng, vì Gateway thức 24/7 và cứ 5 giây hỏi DB một lần (mục 5.1).
- Bí mật (khóa, token tunnel, chuỗi nối) lọt vào repo công khai, chat hay nhật ký.
- Máy ảo bị chiếm vì mở cổng thừa hoặc SSH bằng mật khẩu.

## 3. Ràng buộc đã kiểm

| Mục | Giá trị (trang chính thức) |
|---|---|
| Azure for Students | $100 dùng trong 12 tháng, **không cần thẻ**. Gia hạn hằng năm khi còn là sinh viên. Hết tín dụng thì gói **bị khóa** (không tự trừ tiền), muốn chạy tiếp phải tự chuyển Pay-As-You-Go. Điều kiện: ≥ 18 tuổi, học chính quy, xác minh bằng email trường. Gói không dùng quá 90 ngày thì Microsoft có thể gỡ máy |
| Máy ảo free 12 tháng | 750 giờ/tháng **mỗi loại** B1s (1 vCPU/1 GiB), B2pts v2 (ARM, 2 vCPU/1 GiB), B2ats v2 (AMD, 2 vCPU/1 GiB, CPU nền 20%). Không thấy ghi giới hạn hệ điều hành hay vùng |
| Đĩa, IP công khai | **Không** thấy trong danh sách miễn phí, nên coi như **trừ vào $100** [chưa kiểm giá] |
| Băng thông ra | 100 GB/tháng đầu miễn phí ở mọi vùng |
| Gửi mail | Azure chặn cổng 25 ra ngoài; trang Microsoft ghi cổng 587 (SMTP có xác thực) không bị chặn. Code gửi qua `smtp.gmail.com:465` TLS (`services/mail/gmailSmtp.ts`). Trang không nhắc 465 là bị chặn, nhưng cũng không khẳng định là mở: **kiểm bằng gửi thử** (5.3). Nếu 465 bị chặn thì đổi sang 587 STARTTLS (việc code nhỏ) |
| Cloudflare Tunnel | Có ở mọi gói. Tunnel cố định **phải có tên miền thêm vào Cloudflare**. Tunnel "nhanh" (`trycloudflare.com`) đổi địa chỉ mỗi lần chạy, không hỗ trợ SSE, nên không dùng |
| Giới hạn proxy Cloudflare (gói Free) | Thân yêu cầu tối đa 100 MB; chờ máy gốc trả lời tối đa 125 giây (lỗi 524); kết nối rảnh tối đa 900 giây. WebSocket có ở mọi gói, nhưng Cloudflare có thể cắt WebSocket khi cập nhật hệ thống |
| Neon Free | 100 CU-giờ/project/tháng. Compute ngủ sau 5 phút không hoạt động (cố định ở gói Free), thức lại trong vài trăm ms. Kết nối mở mà rảnh có giữ compute thức không: **[chưa kiểm]** |
| GitHub Student Pack: tên miền | Name.com (một tên miền chọn trong 25+ đuôi như .live, .app, .dev), Namecheap (.me 1 năm), .TECH (1 năm) |
| Code hiện tại | Chat đính kèm ≤ 2 MiB, góp ý video ≤ 50 MiB (dưới 100 MB). Ping WebSocket 25 giây (dưới 900 giây). `trustProxy` bật ở production |

## 4. Các phương án đã cân nhắc (người dùng chọn A, rồi chọn cách (b) cho địa chỉ)

| Phương án | Đánh đổi | Kết quả |
|---|---|---|
| **A. Một máy ảo Azure nhỏ, free** (B2ats v2) chạy Gateway; Neon + Pages giữ nguyên | Hết ngủ, đĩa bền, không tốn tín dụng cho máy. Đổi lại phải tự quản máy (cập nhật, bảo mật, tự bật lại) | **Chọn** |
| B. A + một máy 8 GiB (B2as v2) chỉ bật khi dựng âm thanh | VieNeu chạy được trên server. Rủi ro quên tắt làm cạn $100, khóa cả gói | Để sau (mục 9) |
| C. Giữ Render free, thêm R2 | Ít thay đổi nhất. Vẫn ngủ, vẫn thiếu RAM | Bỏ. `render.yaml` giữ lại làm đường lui (mục 8) |
| Heroku (Student Pack) | $13/tháng × 24 tháng, **bắt buộc thẻ**, máy 0,5 GB | Bỏ |
| Oracle Always Free | Không thuộc gói sinh viên; trang Oracle chặn công cụ tra | Bỏ (chưa kiểm) |

**Địa chỉ HTTPS** (người dùng chọn (b) ngày 04/12):
- (a) Caddy + tên Azure `*.cloudapp.azure.com`: không cần tên miền, nhưng phải mở cổng 80/443.
- **(b) Tên miền free của Student Pack + Cloudflare Tunnel: CHỌN.** Máy không mở cổng web nào ra mạng, tên đẹp, web cũng dùng được tên miền này. Đổi lại thêm bước nhận tên miền và chuyển nameserver sang Cloudflare; tên miền hết hạn sau 1 năm (đủ tới buổi chấm); chịu giới hạn proxy ở mục 3.

## 5. Thiết kế

### 5.1 Việc code bắt buộc TRƯỚC khi lên Azure: cho Neon ngủ được

Hiện Gateway có các việc nền chạm DB (tìm thấy trong `apps/gateway/src`):

| Việc | Chu kỳ | Tệp |
|---|---|---|
| Quét cuộc gọi treo (`calls.sweep`, 2 truy vấn mỗi lần) | **5 giây** | `app.ts` (`CALL_SWEEP_EVERY_MS`), `services/calls/calls.ts` |
| Dọn tệp chat | **10 phút** | `routes/chatAttachments.ts` (`MAINTENANCE_EVERY_MS`) |
| Xóa tài khoản đến hạn | 1 giờ | `app.ts` |
| Dọn push | 6 giờ | `services/push/notify.ts` |
| Dọn audit, chat, góp ý | 24 giờ | `app.ts`, `jobs/*` |

Pool postgres-js: `max: 10`, không có `idle_timeout` (`db/client.ts`).

Hệ quả: Gateway thức 24/7 thì việc quét 5 giây giữ Neon thức liên tục. Ước tính ở mức compute nhỏ nhất 0,25 CU là 0,25 × 730 giờ ≈ 180 CU-giờ, vượt 100 [ước tính, chưa đối chiếu mức CU thật của project]. Việc dọn tệp 10 phút một lần cũng giữ Neon thức phần lớn thời gian.

**Yêu cầu** (việc `sua-nho`/`lam-tinh-nang`, có test, `kien-truc` rà vì đụng DB):
1. Quét cuộc gọi **chỉ chạm DB khi có cuộc gọi chưa kết thúc**. Ví dụ: giữ cờ hay bộ đếm trong bộ nhớ, bật khi `start`, tắt khi mọi cuộc gọi đã kết thúc. Lúc khởi động quét một lần để bắt cuộc gọi treo từ lần chạy trước. Hành vi hết giờ đổ chuông / cuộc gọi treo giữ như cũ.
2. Dọn tệp chat: giãn chu kỳ lên **≥ 1 giờ**.
3. Pool postgres-js: thêm `idle_timeout` (ví dụ 60 giây) để kết nối rảnh tự đóng.
4. Đo: sau khi lên Azure, xem Neon → Usage 2–3 ngày. Mục tiêu dưới khoảng 2,5 CU-giờ/ngày.

Cách làm cụ thể (cờ hay bộ đếm, số giây) để người làm quyết; tiêu chí là các test hiện có của cuộc gọi vẫn xanh, và có test mới chứng minh "không có cuộc gọi thì `sweep` không truy vấn DB".

### 5.2 Máy ảo

- Gói: Azure for Students (người dùng tự đăng ký bằng email trường).
- Vùng: **Southeast Asia (Singapore)**, cùng vùng với Neon. Nếu gói sinh viên không cho tạo B2ats v2 ở đó, lần lượt thử East Asia (Hong Kong), rồi Japan East. Ghi lại vùng đã dùng.
- Kích thước: **Standard_B2ats_v2** (x64, nằm trong 750 giờ free). Dự phòng: B1s.
- Hệ điều hành: Ubuntu Server 24.04 LTS (x64).
- Đĩa: đĩa hệ điều hành **Standard SSD nhỏ nhất** mà ảnh Ubuntu cho phép. Trước khi bấm tạo, người dùng xem giá dự kiến trên màn tạo máy (hoặc Pricing Calculator) và ghi lại.
- Mạng:
  - Nhóm bảo mật (NSG) **chỉ mở cổng 22 (SSH)**, và chỉ cho IP hiện tại của người dùng. Không mở 80/443, vì web đi qua tunnel.
  - IP công khai: giữ một IP (cần cho SSH và cho máy ra Internet). Có cần IP để máy ra Internet hay không, và giá IP: **[chưa kiểm]**. Người làm kiểm khi tạo máy. Nếu bỏ được IP thì SSH qua Cloudflare Access cho tunnel, hoặc Azure Serial Console.
- Đăng nhập: chỉ bằng khóa SSH (tắt mật khẩu). Khóa riêng nằm ở `~/.ssh/` trên máy người dùng, không đưa vào repo.
- Cảnh báo chi tiêu: **[Người dùng]** tạo Budget trong Cost Management, ngưỡng $10 / $30 / $60, gửi email. Mỗi tuần xem Cost Management một lần (gộp với việc xem Neon Usage).

### 5.3 Cài đặt trên máy (script trong repo, không chứa bí mật)

Thư mục mới `deploy/azure/` (tên để người làm quyết), gồm:
- `bootstrap.sh`, chạy một lần với sudo:
  - tạo user hệ thống `becutit`; bật swap 2 GiB;
  - bật `unattended-upgrades`; bật `ufw` chỉ cho SSH;
  - cài Node 24 (bản chính thức, cố định phiên bản) và `cloudflared` (kho apt chính thức của Cloudflare);
  - tạo các thư mục `/opt/becutit/releases/`, `/var/lib/becutit/blobs`, `/var/lib/becutit/tts`, `/etc/becutit/` (quyền 700, chủ `becutit`).
- `becutit-gateway.service` (systemd):
  - chạy `node /opt/becutit/current/apps/gateway/dist/index.js` bằng user `becutit`, `EnvironmentFile=/etc/becutit/gateway.env`;
  - `Restart=always`;
  - các khóa siết thông thường (`NoNewPrivileges`, `ProtectSystem=strict` kèm `ReadWritePaths=/var/lib/becutit`…).
- `update.sh <tag>`: tải gói build của tag từ GitHub Releases (repo công khai, không cần token), kiểm SHA-256, giải nén vào `releases/<tag>`, đổi symlink `current`, khởi động lại, gọi `http://127.0.0.1:4000/healthz`. Hỏng thì tự trả symlink về bản trước và khởi động lại.
- `gateway.env.example`: danh sách **tên** biến cho máy ảo (lấy từ bảng biến của Render ở kế hoạch cũ, Task 2), giá trị để trống.

Biến khác với bản Render:

| Biến | Giá trị trên Azure |
|---|---|
| `HOST` | `127.0.0.1`: chỉ tunnel gọi được Gateway; `trustProxy` tin `X-Forwarded-For` nên **bắt buộc** không lộ cổng 4000 ra ngoài |
| `PORT` | `4000` |
| `BLOB_DIR` | `/var/lib/becutit/blobs` (bền) |
| `TTS_AUDIO_DIR` | `/var/lib/becutit/tts`. Mặc định nằm trong bản release ở `/opt`, chỗ mà `ProtectSystem=strict` không cho ghi |
| `BLOB_TOTAL_CAP_MB`, `CHAT_BLOB_TOTAL_CAP_MB` | Tính theo đĩa còn trống, chừa ≥ 30% cho hệ điều hành và bản build (người làm đề xuất số) |
| `FCM_SERVICE_ACCOUNT_FILE` | `/etc/becutit/fcm-service-account.json` (quyền 600) |
| `PUBLIC_BASE_URL` | `https://api.<tên miền>` |
| `CORS_ORIGIN` | `https://<tên miền>,https://<dự án>.pages.dev,https://localhost` |
| `JWT_SECRET`, `AUDIT_IP_SALT`, `AUTH_OTP_PEPPER`, `CHAT_BLOB_URL_SECRET` | Sinh **trên máy ảo** bằng `openssl rand -base64 48`, mỗi khóa một lần, ghi thẳng vào `gateway.env`, không in ra. **Không** đổi `AUDIT_IP_SALT` về sau |

Các biến bí mật còn lại (AI, Google, TURN, mail) do **[Người dùng]** dán vào `/etc/becutit/gateway.env` qua SSH (`sudo nano`), không qua chat.

Mail (bật): `MAIL_PROVIDER=gmail-smtp`, `MAIL_SMTP_USER` = Gmail riêng của app, `MAIL_SMTP_PASS` = mật khẩu ứng dụng **mới** (theo Task 7: xoay khóa đã lộ). Giữ trần mặc định `MAIL_DAILY_CAP=450`. Kiểm ngay sau khi cài: từ máy ảo thử mở kết nối TLS tới `smtp.gmail.com:465` (ví dụ `openssl s_client -connect smtp.gmail.com:465`, không gửi mật khẩu), rồi một lượt OTP thật ở smoke test.

SSH (chỉ một người quản lý): NSG mở cổng 22 cho IP hiện tại. Khi IP mạng nhà đổi, người dùng sửa luật NSG trên Azure Portal (hướng dẫn ghi trong tài liệu vận hành), hoặc dùng "Run command" / Serial Console của Azure khi khẩn cấp.

### 5.4 Tên miền và Cloudflare Tunnel

1. **[Người dùng]** nhận một tên miền free trong GitHub Student Pack: Name.com, Namecheap (.me) hoặc .TECH; chọn bên nào để người dùng quyết. Ghi ngày hết hạn.
2. **[Người dùng]** thêm tên miền vào Cloudflare (gói Free), đổi nameserver ở nơi đăng ký sang hai nameserver Cloudflare đưa, rồi chờ trạng thái Active.
3. **[Người dùng]** Zero Trust → Networks → Tunnels → tạo tunnel cố định `becutit-gateway` → thêm public hostname `api.<tên miền>` trỏ tới `http://127.0.0.1:4000`. Cloudflare đưa một lệnh cài có token; người dùng tự chạy lệnh đó trên máy ảo, **không** dán token vào chat. Kết quả là `cloudflared` chạy thành dịch vụ systemd.
4. Web: **[Người dùng]** gắn tên miền gốc `<tên miền>` (hoặc `app.<tên miền>`) vào dự án Pages (Custom domains). Giữ cả `*.pages.dev`.
5. Google OAuth (client Web): thêm origin `https://<tên miền>`.
6. Build web và APK với `VITE_GATEWAY_URL=https://api.<tên miền>`.

Lưu ý thiết kế:
- Gọi AI có trả SSE: dòng chảy phải có dữ liệu hoặc nhịp giữ kết nối trong vòng 125 giây. Người làm kiểm bằng một lượt chat dài thật qua tunnel.
- WebSocket bị Cloudflare cắt lúc họ cập nhật: client đã tự nối lại và bù tin bằng `afterSeq`. Kiểm bằng cách khởi động lại `cloudflared` giữa lúc chat.
- IP thật của người dùng: với `trustProxy`, `req.ip` phải là IP thật (từ `X-Forwarded-For` do cloudflared gắn), không phải `127.0.0.1`. Nếu sai thì mọi người dùng chung một hạn mức theo IP (tạo tài khoản khách, đăng nhập quản trị), dẫn tới khóa nhầm. **Bắt buộc kiểm** ở smoke test. Nếu sai thì đọc `CF-Connecting-IP` (việc code nhỏ, `kien-truc` rà).

### 5.5 Build và triển khai

- Workflow GitHub Actions mới (ví dụ `.github/workflows/gateway-release.yml`), chạy khi đẩy tag `trien-khai-*`:
  - `corepack pnpm install --frozen-lockfile`, build `@vietlearning/gateway...`;
  - đóng gói phần chạy được (ví dụ `pnpm deploy --prod`, hoặc cách khác người làm chọn, miễn chạy được bằng `node apps/gateway/dist/index.js` và có thư mục `drizzle/`);
  - tạo `.tar.gz` kèm `.sha256`, đăng lên GitHub Release của tag.
  - Không có bí mật nào trong workflow. Lưu ý phút Actions: repo công khai, nhưng bộ nhớ 22/11 ghi từng hết phút; nếu lỗi do hết phút thì build trên máy người dùng rồi tải lên Release bằng `gh` (đường dự phòng).
- Máy ảo **không** tự build (1 GiB RAM dễ hết bộ nhớ khi chạy turbo/tsc).
- Triển khai = SSH vào máy, chạy `sudo /opt/becutit/update.sh trien-khai-AAAAMMDD`. Trước đó chạy migration Neon từ máy người dùng (`db:migrate:neon`, giữ như Task 1 / Task 8 cũ).
- Không cho GitHub giữ khóa SSH vào máy (không tự triển khai, đúng D6).

### 5.6 Theo dõi

- UptimeRobot gọi `https://api.<tên miền>/healthz` mỗi 5 phút. Bây giờ không còn lo đốt giờ chạy như Render; chỉ cần Neon ngủ được, mà `/healthz` không chạm DB.
- Azure Budget (mục 5.2), Neon Usage hằng tuần.
- `journalctl -u becutit-gateway` thay cho tab Logs của Render.

### 5.7 Sao lưu

- DB: giữ nguyên cách của Neon (`docs/van-hanh/BACKUP.md`).
- Tệp trên đĩa (`/var/lib/becutit/blobs`): đồ án chấp nhận **không sao lưu**. Ghi rõ trong `CHECKLIST-PHAT-HANH.md`. Muốn có thì chụp đĩa (snapshot) thủ công trước buổi chấm; giá snapshot **[chưa kiểm]**.

## 6. Thay đổi kế hoạch triển khai (sau khi spec này được duyệt)

Viết lại `docs/superpowers/plans/2026-12-02-trien-khai-do-an.md` (giữ tên tệp, đổi tiêu đề):
- **Task 0:** thêm điều kiện "việc mục 5.1 đã gộp". Giữ điều kiện "Dự án 4 Task 15–19 đã gộp". Tách thành hai pha:
  - **Pha chuẩn bị** (song song, từ 05/12): việc 5.1; người dùng tạo Azure, nhận tên miền, chuyển nameserver (có thể mất tới 24 giờ); cài máy, tunnel, chạy bản thử trên nhánh Neon `thu-ha-tang`.
  - **Pha lên mạng** (sau khi Task 15–19 gộp, mong muốn ~09/12): tag mốc → migration `main` Neon → `update.sh` → đổi hostname → Pages → APK → smoke test.
- **Task 4 (APK):** giữ như cũ, build sau Task 11/15/16, từ tag mốc.
- **Task 7:** mật khẩu ứng dụng Gmail nằm trong đợt xoay khóa (mail bật).
- **Task 2 (Render)** thay bằng: Task 2a tạo gói Azure + máy ảo + Budget; Task 2b `bootstrap.sh` + `gateway.env`; Task 2c tên miền + Cloudflare + tunnel; Task 2d workflow Release + `update.sh` lần đầu.
- **Task 3:** `VITE_GATEWAY_URL` mới, thêm custom domain Pages, thêm origin Google.
- **Task 5:** bỏ bước 8 (khởi động nguội). Sửa bước 9: ảnh vẫn còn sau `systemctl restart`. Thêm các bước kiểm: IP thật (5.4), SSE dài, nối lại WebSocket, Neon Usage sau 48 giờ.
- **Task 6:** viết lại bảng rủi ro. Bỏ R1/R2 kiểu Render; thêm: hết tín dụng Azure, tên miền hết hạn, Neon CU-giờ, cập nhật bảo mật máy ảo. R4: mail đã bật; rủi ro còn lại là cổng 465 (kiểm ở 5.3) và trần 450 thư/ngày.
- **Task 8:** triển khai bằng tag → Release → `update.sh`. Rollback = `update.sh <tag cũ>`.
- **Task 9A:** ping 5 phút được phép.
- **Quyết định:** D1 thành tên miền và tên máy; D2 viết lại; thêm D11 (chọn nhà đăng ký tên miền), D12 (vùng Azure).
- `render.yaml` và test của nó **giữ lại** làm đường lui (mục 8), ghi chú "không dùng, chỉ dự phòng".

## 7. Việc của người dùng (cần đăng nhập/xác minh, Claude không làm thay)

1. Đăng ký Azure for Students bằng email trường; tạo máy ảo theo 5.2; tạo Budget.
2. Nhận tên miền trong Student Pack; thêm vào Cloudflare; đổi nameserver; tạo tunnel và chạy lệnh cài trên máy ảo.
3. Dán các khóa bí mật vào `/etc/becutit/gateway.env`, dán tệp FCM.
4. Thêm custom domain cho Pages; thêm origin ở Google OAuth.

Claude viết script và hướng dẫn từng bước, chạy kiểm từ ngoài (gọi HTTPS công khai), và chạy lệnh trên máy ảo qua SSH nếu người dùng cho phép (mỗi lần một lời đồng ý, theo kế hoạch cũ).

## 8. Đường lui

- Hết tín dụng hoặc Azure khóa gói: dùng lại `render.yaml` (phương án C) với cùng Neon. Đổi tunnel hostname hoặc DNS `api.<tên miền>` sang dịch vụ Render (CNAME, Render hỗ trợ tên miền riêng [chưa kiểm ở gói free]), nên app và APK không phải build lại.
- Đây là lợi ích phụ của địa chỉ `api.<tên miền>`: đổi máy không phải đổi app.

## 9. Hướng mở rộng (không làm bây giờ)

- Phương án B: máy 8 GiB chỉ bật khi dựng âm thanh, trả bằng tín dụng. Cần tra giá theo giờ của B2as v2 và một script tự tắt máy.
- `BLOB_PROVIDER=r2` khi cần nhiều máy hoặc cần sao lưu tệp.

## 10. Để lại cho người làm quyết

- Tên thư mục script, cách đóng gói bản build, số `idle_timeout`, cách cờ cho quét cuộc gọi, trần dung lượng blob.
- Có giữ IP công khai hay không (theo kết quả kiểm khi tạo máy).

## Nguồn đã đọc (03–04/12/2026)

- education.github.com/pack
- azure.microsoft.com/en-us/free/students/ ; azure.microsoft.com/en-us/pricing/offers/ms-azr-0170p/ ; azure.microsoft.com/en-us/pricing/free-services/ ; azure.microsoft.com/en-us/pricing/details/bandwidth/
- learn.microsoft.com: kích thước máy bv1, basv2, bpsv2; public-ip-addresses; troubleshoot-outbound-smtp-connectivity
- heroku.com/github-students ; devcenter.heroku.com (dyno-sizes, eco-dyno-hours)
- developers.cloudflare.com: tunnel, create-remote-tunnel, quick tunnels, network/websockets, fundamentals/reference/connection-limits, cache/concepts/default-cache-behavior
- neon.com/docs/introduction/scale-to-zero ; neon.com/pricing
- oracle.com/cloud/free: bị chặn (403), chưa đọc được
