# Kế hoạch: Gateway trên máy ảo Azure for Students + tên miền + Cloudflare Tunnel

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Mục tiêu:** Gateway chạy 24/7 trên máy ảo Azure (không ngủ, đĩa bền) ở địa chỉ cố định `https://api.<tên miền>`, thay cho Render free. Neon và Cloudflare Pages giữ nguyên.

**Kiến trúc:**
- Máy ảo Ubuntu chạy Gateway bằng systemd, chỉ nghe ở `127.0.0.1:4000`.
- `cloudflared` (tunnel cố định) đưa `api.<tên miền>` vào máy. Máy chỉ mở cổng SSH, và chỉ cho IP của người dùng.
- Bản build do GitHub Actions đóng gói theo tag và đăng lên GitHub Release; máy ảo kéo về bằng `update.sh <tag>`.

**Công nghệ:** Ubuntu 24.04 LTS, Node 24, systemd, cloudflared, GitHub Actions, Fastify 4 + postgres-js (Gateway sẵn có), pnpm 12.9.1 qua `corepack pnpm`.

**Spec:** `docs/superpowers/specs/2026-12-04-gateway-azure-design.md` (đã duyệt 04/12/2026). Kế hoạch này **thay** Task 2 (Render) và sửa Task 0, 5, 6, 8, 9A của `docs/superpowers/plans/2026-12-02-trien-khai-do-an.md`. Các Task 1, 3, 4, 7 ở tệp đó vẫn dùng, chỉ đổi địa chỉ `onrender.com` thành `api.<tên miền>`.

## Ràng buộc chung

- Repo công khai: **không** ghi giá trị bí mật vào repo, PR, nhật ký hay chat. Bí mật chỉ nằm ở `~/.becutit/*.env` (máy người dùng) và `/etc/becutit/` (máy ảo, quyền 600/700).
- Claude **không** đăng nhập Azure, Cloudflare, nhà đăng ký tên miền hay Neon thay người dùng. Bước trên các trang đó là **[Người dùng]**. Lệnh chạy trên máy ảo qua SSH là **[Claude, cần đồng ý]**, mỗi lần một lời đồng ý.
- Gateway trên máy ảo: `NODE_ENV=production`, `AUTH_REQUIRED=true`, `HOST=127.0.0.1`, `PORT=4000`, `CHAT_ENABLED=true`, `ADMIN_API_ENABLED=false`, `MAIL_PROVIDER=gmail-smtp`.
- **Triển khai thật một lần, sau khi Dự án 4 Task 15–19 đã gộp** (người dùng xác nhận lại 04/12). Trước đó máy ảo chỉ chạy **bản thử** trên nhánh Neon `thu-ha-tang` với hostname `api-thu.<tên miền>`.
- Không tự triển khai (D6): GitHub không giữ khóa SSH vào máy ảo.
- Không sửa migration đã phát hành. Việc đụng DB phải qua `kien-truc` rà. Không gì vào `main` nếu chưa qua skill `kiem-truoc-khi-gop`.
- Mỗi Task xong ghi một dòng `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`.

## Review Focus

1. **Gateway nhận `req.ip` = 127.0.0.1 sau tunnel.** Khi đó mọi người dùng chung một hạn mức theo IP: tạo tài khoản khách bị 429 hàng loạt, đăng nhập quản trị khóa nhầm. Kiểm ở Task 4 bước 6.
2. **Cổng 4000 lộ ra ngoài.** `trustProxy` đang bật, nên ai gọi thẳng được cổng 4000 sẽ giả `X-Forwarded-For`. Phải có `HOST=127.0.0.1` và tường lửa chỉ mở 22. Test tĩnh ở Task 2, kiểm thật ở Task 4 bước 6.
3. **`update.sh` hỏng giữa chừng** (tải lỗi, sai SHA-256, bản mới không qua `/healthz`). Gateway phải còn chạy bản cũ. Test ở Task 2.
4. **Neon không ngủ** vì Gateway thức 24/7. Đo ở Task 4 bước 8 sau 48 giờ.
5. **Cổng 465 tới Gmail bị chặn trên Azure.** Mail OTP im lặng hỏng. Kiểm ở Task 4 bước 6.

---

## Task 1: Gateway — cho Neon ngủ được (bắt buộc trước khi lên Azure)

Agent: `sua-nho` (Sonnet). `kien-truc` rà vì đụng DB.

**Tệp:**
- Modify: `apps/gateway/src/services/calls/calls.ts`: thêm `sweepIfNeeded()`.
- Modify: `apps/gateway/src/app.ts:345-348`: bộ hẹn giờ 5 giây gọi `sweepIfNeeded()` thay cho `sweep()`.
- Modify: `apps/gateway/src/routes/chatAttachments.ts:24`: `MAINTENANCE_EVERY_MS` từ `10 * 60_000` thành `60 * 60_000`.
- Modify: `apps/gateway/src/db/client.ts`: tách tùy chọn postgres-js thành hằng `PG_CLIENT_OPTIONS`, thêm `idle_timeout`.
- Test: `apps/gateway/test/calls-idle.test.mjs` (mới), `apps/gateway/test/db-client-options.test.mjs` (mới).

**Interfaces:**
- Produces:
  - `CallsService.sweepIfNeeded(): Promise<boolean>`. Trả `true` nếu lần này có chạm DB.
  - `export const PG_CLIENT_OPTIONS: { max: 10; idle_timeout: 60; onnotice: () => void }` trong `db/client.ts`.
- Giữ nguyên `sweep()` (test cũ và `startChatCleanupJob({ sweepCalls })` vẫn gọi trực tiếp).

**Hành vi `sweepIfNeeded()`:**
- Biến trong bộ nhớ `mayHaveOpenCalls` (mặc định `true`, để lần đầu sau khi khởi động vẫn bắt cuộc gọi treo từ lần chạy trước) và bộ đếm thế hệ `startGen` (số nguyên, mặc định 0).
- `start()`: đặt `mayHaveOpenCalls = true` và tăng `startGen` **trước** khi ghi cuộc gọi vào DB. Như vậy mọi truy vấn kiểm tra bắt đầu sau đó đều thấy thế hệ mới.
- Nếu `mayHaveOpenCalls` là `false` thì trả `false` ngay, không gọi `db.get()`.
- Nếu `true`:
  1. ghi lại `gen = startGen`;
  2. chạy `sweep()`;
  3. truy vấn "còn cuộc gọi nào `endedAt IS NULL` không" (`limit 1`);
  4. **chỉ** đặt `mayHaveOpenCalls = false` khi truy vấn ra rỗng **và** `startGen === gen`. Nếu có `start()` xen vào giữa lúc chờ truy vấn thì giữ `true`, vì truy vấn có thể đã đọc trạng thái cũ (chống mất cập nhật, theo rà Codex PR #87);
  5. trả `true`.
- Không cần khóa: Node chạy một luồng, nên chỉ có xen kẽ ở các điểm `await`.

- [ ] **Bước 1: viết test đỏ** `apps/gateway/test/calls-idle.test.mjs` (dùng `callApp`, `dm` của `call-helpers.mjs`):
  - `test('sweepIfNeeded: khởi động quét một lần rồi im khi không có cuộc gọi')`: `assert.equal(await t.app.calls.sweepIfNeeded(), true)`; lần hai `assert.equal(..., false)`.
  - `test('sweepIfNeeded: có cuộc gọi mở thì quét, kết thúc rồi thì im')`: sau hai lần trên, mở một cuộc gọi bằng `POST /v1/calls` → `sweepIfNeeded()` là `true`; `t.advance(46_000)` → `sweepIfNeeded()` là `true` và cuộc gọi kết thúc với `endReason = 'no_answer'`; lần kế tiếp là `false`.
  - `test('sweepIfNeeded: start xen giữa lúc kiểm tra không bị mất')`:
    - đưa về trạng thái im (hai lần gọi đầu);
    - gọi `const p = t.app.calls.sweepIfNeeded()` nhưng **chưa** `await`, rồi `await` `POST /v1/calls` (start), rồi `await p`;
    - kết quả đúng: `sweepIfNeeded()` lần kế tiếp là `true`;
    - `t.advance(46_000)` + `sweepIfNeeded()` thì cuộc gọi kết thúc với `no_answer`.
    - Ghi chú: với `mayHaveOpenCalls = false` lúc đầu, `p` trả `false` ngay nên không xen được. Vì vậy dựng ca này ngay sau khi khởi động (`mayHaveOpenCalls` còn `true`): gọi `p` trước, start, rồi `await p`.
- [ ] **Bước 2: chạy test, phải đỏ.** Từ `apps/gateway`: `corepack pnpm build && node --test test/calls-idle.test.mjs`. Kết quả đúng: FAIL, `sweepIfNeeded is not a function`.
- [ ] **Bước 3: cài `sweepIfNeeded`** trong `calls.ts` theo "Hành vi" ở trên, rồi đổi bộ hẹn giờ trong `app.ts` sang gọi nó.
- [ ] **Bước 4: viết test** `apps/gateway/test/db-client-options.test.mjs`: `import { PG_CLIENT_OPTIONS } from '../dist/db/client.js'`; `assert.equal(PG_CLIENT_OPTIONS.max, 10)`; `assert.equal(PG_CLIENT_OPTIONS.idle_timeout, 60)`.
- [ ] **Bước 5: tách `PG_CLIENT_OPTIONS`** trong `client.ts`, dùng nó ở chỗ gọi `postgres(config.DATABASE_URL, …)`. Đổi `MAINTENANCE_EVERY_MS` trong `chatAttachments.ts`.
- [ ] **Bước 6: chạy toàn bộ test Gateway.** `corepack pnpm --filter @vietlearning/gateway build && corepack pnpm --filter @vietlearning/gateway test`. Kết quả đúng: mọi test xanh, có 3 ca mới.
- [ ] **Bước 7: commit, mở PR, nhờ `kien-truc` rà, qua `kiem-truoc-khi-gop`, gộp.**
  ```bash
  git add apps/gateway/src apps/gateway/test/calls-idle.test.mjs apps/gateway/test/db-client-options.test.mjs
  git commit -m "fix(gateway): chỉ quét cuộc gọi khi còn cuộc gọi mở, idle_timeout cho pool, giãn dọn tệp chat 1 giờ (Neon ngủ được)"
  ```

## Task 2: Script máy ảo `deploy/azure/` (không bí mật, có test tĩnh)

Agent: `lam-tinh-nang` (Sonnet). `kien-truc` rà (bảo mật máy chủ).

**Tệp (tạo mới):**
- `deploy/azure/bootstrap.sh`: chạy một lần với sudo. Theo spec 5.3: tạo user `becutit`, swap 2 GiB, `unattended-upgrades`, `ufw` chỉ cho `OpenSSH`, Node 24 bản chính thức (cố định phiên bản trong một biến ở đầu tệp), `cloudflared` từ kho apt Cloudflare, các thư mục `/opt/becutit/releases`, `/var/lib/becutit/blobs`, `/var/lib/becutit/tts`, `/etc/becutit` (700, chủ `becutit`). Tắt SSH bằng mật khẩu (`PasswordAuthentication no`). Chạy lại nhiều lần không hỏng.
- `deploy/azure/becutit-gateway.service`: `User=becutit`, `EnvironmentFile=/etc/becutit/gateway.env`, `WorkingDirectory=/opt/becutit/current`, `ExecStart=/usr/bin/node apps/gateway/dist/index.js`, `Restart=always`, `NoNewPrivileges=true`, `ProtectSystem=strict`, `ReadWritePaths=/var/lib/becutit`, `PrivateTmp=true`.
- `deploy/azure/update.sh`: `update.sh <tag>`.
  - Tải `gateway-<tag>.tar.gz` và `.sha256` từ `https://github.com/PhiHungVo00/CuTit/releases/download/<tag>/`, rồi `sha256sum -c`.
  - Giải nén vào `/opt/becutit/releases/<tag>`, đổi symlink `current` một cách nguyên tử (`ln -sfn` sang tên tạm rồi `mv -T`).
  - `systemctl restart becutit-gateway`, rồi chờ tới 60 giây cho `curl -fsS http://127.0.0.1:4000/healthz`.
  - Hỏng ở bất kỳ bước nào: trả symlink về bản trước, khởi động lại, thoát mã ≠ 0.
  - Giữ 3 bản gần nhất.
  - Biến `BECUTIT_RELEASE_BASE_URL` và `BECUTIT_ROOT` đổi được để test.
- `deploy/azure/gateway.env.example`: chỉ **tên** biến (giá trị trống), cộng các giá trị không bí mật đã chốt ở "Ràng buộc chung" và spec 5.3 (`BLOB_DIR=/var/lib/becutit/blobs`, `TTS_AUDIO_DIR=/var/lib/becutit/tts`, `FCM_SERVICE_ACCOUNT_FILE=/etc/becutit/fcm-service-account.json`, `HF_TURN_TTL_SEC=600`). Kèm comment hướng dẫn sinh 4 khóa bằng `openssl rand -base64 48`.
- `deploy/azure/README.md`: thứ tự chạy, cách sửa luật NSG khi IP nhà đổi, cách xem log (`journalctl -u becutit-gateway -f`), rollback (`update.sh <tag cũ>`).
- Test: `apps/gateway/test/azure-deploy.test.mjs` (mới), làm theo kiểu `render-blueprint.test.mjs`.

**Interfaces:**
- Produces: tên tệp Release `gateway-<tag>.tar.gz` + `gateway-<tag>.tar.gz.sha256`; trong gói có `apps/gateway/dist/index.js` và `apps/gateway/drizzle/` ở đúng đường dẫn tương đối (Task 3 đóng gói theo đúng hình này).

- [ ] **Bước 1: viết test đỏ** `azure-deploy.test.mjs`:
  - `test('gateway.env.example chỉ khai tên biến Gateway biết')`: mọi khóa trong tệp đều có trong schema `config.ts` (cách đọc giống `render-blueprint.test.mjs`).
  - `test('gateway.env.example không có giá trị bí mật')`: các khóa `JWT_SECRET`, `AUDIT_IP_SALT`, `AUTH_OTP_PEPPER`, `CHAT_BLOB_URL_SECRET`, `DATABASE_URL`, `*_API_KEY`, `HF_TOKEN`, `MAIL_SMTP_PASS`, `TURN_STATIC_CREDENTIAL` đều có giá trị rỗng.
  - `test('Gateway chỉ nghe ở 127.0.0.1')`: `HOST=127.0.0.1` và `NODE_ENV=production`, `AUTH_REQUIRED=true`, `CHAT_ENABLED=true`, `ADMIN_API_ENABLED=false`, `MAIL_PROVIDER=gmail-smtp`.
  - `test('mọi thư mục Gateway ghi đều nằm trong ReadWritePaths')`: `BLOB_DIR` và `TTS_AUDIO_DIR` trong `gateway.env.example` đều bắt đầu bằng `/var/lib/becutit/`. Lý do: `ProtectSystem=strict` làm `/opt` chỉ đọc, mà mặc định `TTS_AUDIO_DIR` nằm trong bản release (`apps/gateway/.data/tts`), nên TTS mới sẽ lỗi khi ghi cache (`cache/TTSCacheProxy.ts`, theo rà Codex PR #87).
  - `test('service chạy bằng user riêng, có siết quyền')`: tệp `.service` chứa `User=becutit`, `NoNewPrivileges=true`, `ProtectSystem=strict`, `ReadWritePaths=/var/lib/becutit`.
  - `test('bootstrap tắt SSH mật khẩu và chỉ mở OpenSSH')`: `bootstrap.sh` chứa `PasswordAuthentication no` và `ufw allow OpenSSH`, không có `ufw allow 4000`/`80`/`443`.
- [ ] **Bước 2: chạy, phải đỏ** (`node --test test/azure-deploy.test.mjs` trong `apps/gateway`). Kết quả đúng: FAIL vì tệp chưa có.
- [ ] **Bước 3: viết 5 tệp** trong `deploy/azure/` như mô tả.
- [ ] **Bước 4: chạy lại test, phải xanh.** Thêm `bash -n deploy/azure/*.sh` (Git Bash) để kiểm cú pháp: không lỗi.
- [ ] **Bước 5: thử `update.sh` trong môi trường giả** (WSL hoặc container Ubuntu nếu máy có; không có thì để Task 4 bước 5 kiểm trên máy ảo, và ghi "chưa kiểm" vào nhật ký). Đặt `BECUTIT_ROOT` vào thư mục tạm, `BECUTIT_RELEASE_BASE_URL=file://…`, rồi thử ba ca: gói tốt → `current` trỏ bản mới; sai SHA-256 → `current` giữ bản cũ, mã thoát ≠ 0; `/healthz` không lên → quay về bản cũ.
- [ ] **Bước 6: commit.**
  ```bash
  git add deploy/azure apps/gateway/test/azure-deploy.test.mjs
  git commit -m "feat(deploy): script máy ảo Azure (bootstrap, systemd, update.sh có quay lui, env mẫu không bí mật)"
  ```

## Task 3: Workflow đóng gói Gateway theo tag

Agent: `lam-tinh-nang` (Sonnet).

**Tệp:**
- Create: `.github/workflows/gateway-release.yml`
- Create: `apps/gateway/scripts/pack-release.mjs`: đóng gói; workflow và người dùng (dự phòng khi hết phút Actions) gọi cùng một script.

**Interfaces:**
- Consumes: hình gói ở Task 2 Interfaces.
- Produces: `node apps/gateway/scripts/pack-release.mjs <tag>` tạo `out/gateway-<tag>.tar.gz` và `.sha256` (định dạng `sha256sum`).

- [ ] **Bước 1: viết `pack-release.mjs`.** Build `@vietlearning/gateway...`, rồi `corepack pnpm --filter @vietlearning/gateway deploy --prod <thư mục tạm>` (hoặc cách khác cho ra cùng hình gói), rồi nén `tar.gz` và ghi SHA-256. Không chép `.env*` hay `.data/`.
- [ ] **Bước 2: kiểm trên máy.** Chạy script với tag `thu-local`; giải nén ra thư mục tạm; ở đó chạy `node apps/gateway/dist/index.js` với `NODE_ENV=development PORT=4999` (PGlite); `Invoke-RestMethod http://127.0.0.1:4999/healthz` ra `healthy`. Dừng đúng PID đã mở (không kill theo tên). Kiểm trong gói không có tệp `.env`: `tar -tzf … | Select-String '\.env'` rỗng.
- [ ] **Bước 3: viết workflow.**
  - Kích hoạt: `push` tag `trien-khai-*` và `workflow_dispatch` (nhập tag).
  - Chạy trên `ubuntu-latest`, Node 24, `corepack pnpm install --frozen-lockfile`, `node apps/gateway/scripts/pack-release.mjs ${{ tag }}`.
  - Tải lên Release bằng `gh release create/upload`, quyền `contents: write`.
  - Không dùng secret nào ngoài `GITHUB_TOKEN`.
- [ ] **Bước 4: commit, PR, CI xanh, gộp** (qua `kiem-truoc-khi-gop`). Thử thật workflow bằng `workflow_dispatch` với tag thử `thu-ha-tang-1` (cần đồng ý vì tạo Release công khai). Kết quả đúng: Release có 2 tệp.
  ```bash
  git add .github/workflows/gateway-release.yml apps/gateway/scripts/pack-release.mjs
  git commit -m "ci: đóng gói Gateway theo tag lên GitHub Release (cho máy ảo kéo về)"
  ```

## Task 4: Pha chuẩn bị — dựng máy ảo, tên miền, tunnel, chạy bản thử

Làm song song với Dự án 4 Task 15–19, sau khi Task 1–3 đã gộp. Mỗi bước kết thúc bằng một dòng nhật ký (không ghi bí mật, không ghi email).

- [ ] **Bước 1 [Người dùng]: Azure for Students.**
  - Đăng ký bằng email trường.
  - Cost Management → Budgets: tạo ngân sách $60 với cảnh báo email ở 15%, 50%, 100% (≈ $10/$30/$60).
- [ ] **Bước 2 [Người dùng]: tạo máy ảo** theo spec 5.2:
  - `Standard_B2ats_v2`, Ubuntu Server 24.04 LTS x64, vùng Southeast Asia (không được thì thử East Asia, rồi Japan East).
  - Đĩa hệ điều hành Standard SSD nhỏ nhất. Đăng nhập bằng khóa SSH (Azure tạo hoặc dùng khóa sẵn trong `~/.ssh`).
  - NSG: inbound chỉ 22, nguồn = IP hiện tại.
  - Ghi lại: giá dự kiến/tháng hiện trên màn tạo, vùng, có IP công khai không.
  - Kiểm [Claude]: `ssh <user>@<ip> uname -a` chạy được (người dùng chạy hoặc cho phép Claude chạy).
- [ ] **Bước 3 [Claude, cần đồng ý]: cài máy.** Chép `deploy/azure/` lên máy (`scp`), chạy `sudo bash bootstrap.sh`.
  - Kiểm: `node -v` ra v24; `sudo ufw status` chỉ có OpenSSH; `systemctl is-enabled unattended-upgrades` ra enabled; chạy `bootstrap.sh` lần hai không lỗi.
- [ ] **Bước 4 [Người dùng]: tên miền + Cloudflare + tunnel.**
  - Nhận tên miền trong GitHub Student Pack (D11: Name.com / Namecheap .me / .TECH), ghi ngày hết hạn.
  - Thêm vào Cloudflare gói Free, đổi nameserver, chờ Active.
  - Zero Trust → Networks → Tunnels → tạo tunnel `becutit-gateway` → public hostname `api-thu.<tên miền>` → `http://127.0.0.1:4000`.
  - Chạy lệnh cài có token trên máy ảo (tự dán, không qua chat).
  - Kiểm [Claude]: `systemctl is-active cloudflared` ra active.
- [ ] **Bước 5 [Người dùng + Claude]: chạy bản thử.**
  - [Người dùng] Neon tạo nhánh `thu-ha-tang` từ `main`.
  - [Người dùng] Tạo `/etc/becutit/gateway.env` từ `gateway.env.example`: `DATABASE_URL` của nhánh thử; 4 khóa sinh bằng `openssl rand`; khóa AI/TURN/mail **mới** (Task 7 của kế hoạch cũ); `PUBLIC_BASE_URL=https://api-thu.<tên miền>`; `CORS_ORIGIN` có `https://localhost` và origin web thử.
  - [Claude, cần đồng ý] `db:migrate:neon` lên nhánh thử (chuỗi nối do người dùng đặt trong biến môi trường cửa sổ của họ), rồi `sudo /opt/becutit/update.sh thu-ha-tang-1`.
  - Kiểm: `update.sh` thoát 0; `Invoke-RestMethod https://api-thu.<tên miền>/healthz` ra `healthy`.
- [ ] **Bước 6 [Claude]: kiểm các điểm Review Focus.**
  - **IP thật:** tạo tài khoản khách từ máy người dùng, rồi xem `journalctl` dòng request. `remoteAddress` phải là IP công khai của người dùng, không phải `127.0.0.1`. Sai thì dừng, mở việc `kien-truc` đọc `CF-Connecting-IP`.
  - **Cổng 4000 kín:** từ máy người dùng, `Test-NetConnection <ip máy ảo> -Port 4000` ra `TcpTestSucceeded: False`.
  - **Mail:** trên máy ảo `timeout 10 openssl s_client -connect smtp.gmail.com:465 -brief </dev/null` có dòng `CONNECTION ESTABLISHED`. Rồi gửi thử OTP thật tới email của người dùng (người dùng xác nhận đã nhận). Bị chặn thì mở việc code đổi sang 587 STARTTLS.
  - **SSE:** một lượt chat AI dài qua `api-thu` trả đủ, không lỗi 524.
  - **WebSocket:** script `.mjs` của kế hoạch cũ Task 5 bước 5 với `wss://api-thu.<tên miền>/ws` mở được. Sau đó `sudo systemctl restart cloudflared` giữa lúc mở: client nối lại được.
  - **Đĩa bền:** gửi ảnh chat, `sudo systemctl restart becutit-gateway`, ảnh vẫn tải được.
  - **TTS ghi được:** gọi TTS với một câu chưa có trong cache: trả âm thanh, có tệp mới trong `/var/lib/becutit/tts`, `journalctl` không có lỗi `EROFS`/`EACCES`.
- [ ] **Bước 7 [Claude]: rollback thử.** `update.sh thu-ha-tang-1` lần hai, rồi `update.sh <tag không tồn tại>`. Kết quả đúng: lần sau thoát ≠ 0 và `/healthz` vẫn `healthy`.
- [ ] **Bước 8 [Người dùng + Claude]: đo Neon sau 48 giờ.** Neon Console → Usage của project. Kết quả đúng: tăng dưới khoảng 2,5 CU-giờ/ngày. Vượt thì quay lại Task 1 tìm truy vấn nền còn sót.
- **Hoàn tác:** `sudo systemctl disable --now becutit-gateway cloudflared`. Xóa tunnel trên Cloudflare. Xóa nhánh Neon `thu-ha-tang`. Xóa máy ảo trên Azure (Delete kèm đĩa và IP để khỏi tính tiền).

## Task 5: Pha lên mạng (chỉ khi Dự án 4 Task 15–19 đã gộp)

Thay Task 2 của kế hoạch cũ. Thứ tự:

- [ ] **Bước 1 [Claude]:** Task 0 của kế hoạch cũ (main xanh, gắn tag `trien-khai-AAAAMMDD`, cần đồng ý). Workflow Task 3 tự đăng Release; kiểm Release có 2 tệp.
- [ ] **Bước 2:** Task 1 của kế hoạch cũ: migration lên nhánh `main` của Neon (có nhánh dự phòng).
- [ ] **Bước 3 [Người dùng]:** sửa `/etc/becutit/gateway.env`:
  - `DATABASE_URL` thành nhánh `main`;
  - `PUBLIC_BASE_URL=https://api.<tên miền>`;
  - `CORS_ORIGIN=https://<tên miền>,https://<dự án>.pages.dev,https://localhost`.
- [ ] **Bước 4 [Người dùng]:** Cloudflare tunnel thêm public hostname `api.<tên miền>` (giữ `api-thu` tới khi xong bước 6 rồi xóa). Xóa nhánh Neon `thu-ha-tang`.
- [ ] **Bước 5 [Claude, cần đồng ý]:** `sudo /opt/becutit/update.sh trien-khai-AAAAMMDD`. Kiểm `https://api.<tên miền>/healthz` ra `healthy`.
- [ ] **Bước 6:** Task 3 của kế hoạch cũ (Pages) với `VITE_GATEWAY_URL=https://api.<tên miền>`, thêm custom domain `<tên miền>` cho Pages, thêm origin Google OAuth `https://<tên miền>`. Rồi Task 4 (APK) với cùng địa chỉ.
- [ ] **Bước 7:** Task 5 của kế hoạch cũ (smoke test) trừ bước 8; lặp lại 6 điểm kiểm ở Task 4 bước 6 của kế hoạch này trên `api.<tên miền>`.
- [ ] **Bước 8 [Người dùng]:** UptimeRobot gọi `https://api.<tên miền>/healthz` mỗi 5 phút, báo về email.
- **Hoàn tác:** `update.sh <tag trước>`. DB như Task 1 cũ. Sự cố máy ảo hay hết tín dụng: đường lui Render (spec mục 8), trỏ `api.<tên miền>` sang dịch vụ Render.

## Task 6: Cập nhật về sau và tài liệu vận hành

- [ ] **Quy trình cập nhật** (thay Task 8 bước 4 của kế hoạch cũ): tag mới → workflow đăng Release → migration Neon trước (nếu có) → `update.sh <tag mới>` → smoke rút gọn.
- [ ] **[Claude]** Thêm mục "Máy ảo Azure" vào `docs/van-hanh/CHECKLIST-PHAT-HANH.md`:
  - URL thật, vùng, tên máy;
  - nơi xem Cost Management và Neon Usage (mỗi tuần);
  - ngày hết hạn tên miền và tín dụng;
  - tệp trên đĩa **không** được sao lưu (spec 5.7); chụp đĩa thủ công trước buổi chấm nếu muốn.
- [ ] **[Claude]** Ghi nhật ký mỗi lần cập nhật: tag, số migration, kết quả smoke test.
