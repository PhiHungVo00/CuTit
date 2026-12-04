# Kế hoạch triển khai đồ án Bé Cu Tít (Neon + Render + Cloudflare Pages + APK ký)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **CẬP NHẬT 04/12/2026: bỏ Render, Gateway chuyển sang máy ảo Azure for Students + tên miền + Cloudflare Tunnel.**
> - Spec: `docs/superpowers/specs/2026-12-04-gateway-azure-design.md`.
> - Kế hoạch mới: `docs/superpowers/plans/2026-12-04-gateway-azure.md`.
> - Tệp này vẫn dùng cho Task 0, 1, 3, 4, 7; thay `https://<dịch vụ>.onrender.com` bằng `https://api.<tên miền>`.
> - **Task 2 (Render) được thay** bằng Task 4–5 của kế hoạch mới. Task 5 bước 8 (khởi động nguội) bỏ. Task 6 R1, R2, R4, Task 8 bước 4 và Task 9A làm theo kế hoạch mới.
> - `render.yaml` giữ lại làm đường lui (spec mục 8), không dùng.
> - Điều kiện "triển khai thật một lần, sau Dự án 4 Task 15–19" vẫn giữ.

**Mục tiêu:** đưa bản chạy thật của Bé Cu Tít lên mạng bằng địa chỉ miễn phí, để người khác dùng được: web PWA trên `*.pages.dev`, Gateway trên `*.onrender.com`, dữ liệu trên Neon (Singapore), APK Android ký bằng keystore chung và trỏ tới Gateway thật.

**Kiến trúc:** đây là "một bản dùng chung, ít mảnh" theo `docs/thiet-ke/DE-XUAT-TRIEN-KHAI.md` mục 2, nhưng thu nhỏ cho đồ án (phạm vi chốt 02/12/2026: bỏ Google Play, không bắt buộc tên miền riêng). Gồm:
- FE tĩnh: Cloudflare Pages.
- Gateway: một tiến trình Node trên Render gói free, dựng từ `render.yaml`.
- DB: Neon Postgres. Gateway tự chạy migration khi mở DB (`apps/gateway/src/db/client.ts`). Script `db:migrate:neon` chạy migration **trước** để lỗi lộ ra sớm.
- Không thêm dịch vụ trả phí nào.

**Công nghệ:** Fastify 4 + Drizzle 0.39 + postgres-js, Vite 6 + vite-plugin-pwa, Capacitor 7 (Android, JDK 21), pnpm 12.9.1 (chỉ gọi qua `corepack pnpm`), Node 24.

**Spec:** `docs/thiet-ke/DE-XUAT-TRIEN-KHAI.md` (đề xuất 21/11, đã được thu hẹp ở trên). Đọc kèm: `docs/van-hanh/{BACKUP,TURN-THIET-LAP,FCM-THIET-LAP,CHECKLIST-PHAT-HANH,PHAT-HANH-BAN-MOI}.md`, `apps/gateway/src/config.ts`.

**Ký hiệu trong từng bước**
- **[Claude]**: phiên Claude tự làm trên máy.
- **[Người dùng]**: cần người dùng làm, vì phải đăng nhập, bấm đồng ý, dán bí mật hoặc trả phí.
- **[Claude, cần đồng ý]**: Claude làm được, nhưng tác động lên dịch vụ thật, nên phải được người dùng gật đầu trong chat ngay trước khi làm.
- **Kiểm:** lệnh để kiểm và kết quả đúng.
- **Hoàn tác:** cách quay lại nếu bước đó hỏng.

---

## Ràng buộc chung

- Repo `PhiHungVo00/CuTit` **công khai**. Không ghi giá trị bí mật vào repo, PR, nhật ký hay chat. Bí mật chỉ nằm ở:
  - `~/.becutit/*.env`
  - `~/.becutit/signing/`
  - bảng biến môi trường của Render và Cloudflare.
- Claude **không đọc, không in và không commit** nội dung `~/.becutit/*.env`, `*.jks`, `*.properties`. Script được phép đọc **đúng một khóa** cần dùng, và không in khóa đó ra.
- Claude **không đăng nhập và không thao tác** trên Render, Neon, Cloudflare hay Google Cloud thay người dùng. Mọi bước trên các trang đó là **[Người dùng]**.
- Gateway production phải có:
  - `NODE_ENV=production`, `AUTH_REQUIRED=true`.
  - `JWT_SECRET`, `AUDIT_IP_SALT`, `AUTH_OTP_PEPPER`, `CHAT_BLOB_URL_SECRET`: mỗi khóa ≥ 32 ký tự, các khóa khác nhau. `config.ts` sẽ từ chối khởi động nếu thiếu hoặc trùng.
- Production mặc định **tắt** chat/gọi (`CHAT_ENABLED`) và trang quản trị (`ADMIN_API_ENABLED`). Đồ án bật chat và để quản trị tắt.
- Không sửa migration đã phát hành (hook chặn). Không triển khai gì khi người dùng chưa đồng ý (AGENTS.md mục 6, giai đoạn 9).
- Mọi việc đều ghi 1 dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`: làm gì, tệp nào, đã kiểm gì, chưa kiểm gì.

## Điều kiện người dùng đã đồng ý (02/12/2026, chuyển qua phiên điều phối)

1. **Tắt tự triển khai trên Render.** Chỉ triển khai thủ công, từ một mốc (tag git) đã qua kiểm. Trong `render.yaml` dùng `autoDeployTrigger: "off"`; đây là tên trường hiện hành, tương đương `autoDeploy: false` kiểu cũ. Nếu Render báo không nhận `autoDeployTrigger` thì đổi sang `autoDeploy: false`, rồi sửa test cho khớp.
2. **Chỉ triển khai thật một lần, khi mọi phần trước đó đã xong.** Thứ tự: gộp PR #73 → làm xong Dự án 4 Task 15–19 → triển khai. Không triển khai giữa chừng.
3. **Lặp lại sau mỗi đợt gộp code** (Task 8):
   - chạy migration mới lên Neon **trước khi** bật bản Gateway mới;
   - đối chiếu biến mới trong `.env.example` với Render.
4. **APK cuối chỉ build sau khi** Dự án 4 Task 11 (FCM native), Task 15 (màn gọi) và Task 16 (native gọi) đã xong.
5. Danh sách biến Render phải có `TURN_PROVIDER=hf`, `HF_TOKEN`, `HF_TURN_TTL_SEC` (đều do PR #73 thêm).
6. **Mục tùy chọn, không tốn tiền** (Task 9): UptimeRobot, Sentry free, thử khôi phục sao lưu Neon (đưa vào Task 5). Thêm hai mục để cân nhắc: "Hướng mở rộng" và "Nền tảng sinh viên".

## Đã có sẵn (người dùng tạo xong trước 02/12/2026)

- Neon project `becutit` (Singapore, Free). Chuỗi nối nằm ở `~/.becutit/deploy.env`, biến `NEON_DATABASE_URL`.
- Tài khoản Render (đăng nhập bằng GitHub `PhiHungVo00`) và tài khoản Cloudflare (dùng Pages).
- Keystore Android chung ở `~/.becutit/signing/`. SHA-1 của nó đã đăng ký ở Google OAuth (client Android) và Firebase.
- TURN: dùng `TURN_PROVIDER=hf` (token Hugging Face), dự phòng `static` (Metered).
- Dự án Google Cloud `be-cu-tit`: có client OAuth web và Android, có Firebase/FCM (nhật ký GG-1, FB-1).

## Tệp đã thêm trong PR này (không chứa bí mật, đã có test)

| Tệp | Vai trò | Kiểm |
|---|---|---|
| `apps/gateway/src/services/deploy/migrateTarget.ts` | Hàm thuần: đọc một khóa từ tệp env, kiểm đích Postgres từ xa, bỏ `-pooler`, ép `sslmode=require`, đếm migration | `apps/gateway/test/deploy-migrate.test.mjs` (3 ca) |
| `apps/gateway/scripts/migrate-neon.ts` + script `db:migrate:neon` | Áp migration lên Neon, hoặc chỉ đếm (`--check`). Không in chuỗi nối | Đã thử: đích cục bộ bị từ chối; thiếu biến thì báo rõ; host sai thì báo `ENOTFOUND` và **không** in mật khẩu |
| `render.yaml` | Blueprint Render cho Gateway: free, Singapore, `/healthz`. Biến bí mật chỉ khai **tên** (`sync: false` hoặc `generateValue: true`) | `apps/gateway/test/render-blueprint.test.mjs` (5 ca: không có giá trị bí mật, đúng tên biến, `--prod=false`, `AUTH_REQUIRED` bật…) |
| `apps/host-shell/public/_headers` | Header của Pages: cache lâu cho `/assets/*`, `nosniff`. Cố ý **không** có `_redirects`, vì Pages tự chạy chế độ SPA khi không có `404.html` | `apps/host-shell/scripts/pages-deploy.test.mjs` |
| `apps/host-shell/.env.example` | Ghi chú `VITE_GOOGLE_WEB_CLIENT_ID`, `VITE_CHAT_ENABLED` (để trống) | — |

## Điểm cần rà kỹ (rủi ro lớn mà không bài test nào phủ)

1. **App Android gọi Gateway bị CORS chặn.** Origin của WebView Capacitor 7 là `https://localhost`. Nếu `CORS_ORIGIN` thiếu giá trị này, mọi yêu cầu từ APK đều lỗi. Bước kiểm ở Task 2 bước 6 và Task 5.
2. **Gateway đang ngủ.** Render free ngủ sau 15 phút không có lượt truy cập, đánh thức mất khoảng 1 phút, trong khi client chỉ chờ khoảng 10 giây (ảnh, giọng nói). Lần đầu mở app sau khi Gateway ngủ, app phải báo lỗi mạng và cho thử lại, không treo. Kiểm ở Task 5 bước 8.
3. **Ảnh và giọng nói trong chat biến mất** sau mỗi lần Render khởi động lại hoặc triển khai lại, vì đĩa của gói free là đĩa tạm và `BLOB_PROVIDER=r2` chưa được viết. Bong bóng tin nhắn phải hiện "không tải được" chứ không làm vỡ màn hình. Kiểm ở Task 5 bước 9.
4. **Bản xem trước của Pages** (`<mã>.<dự án>.pages.dev`) không nằm trong CORS và Google OAuth, nên sẽ không gọi được Gateway. Chỉ dùng địa chỉ production `https://<dự án>.pages.dev`. Ghi rõ ở Task 3.
5. **Hết giờ tính toán của Neon free** (100 CU-giờ/tháng) thì DB ngừng, nhưng `/healthz` không chạm DB nên Render vẫn báo dịch vụ khỏe. Smoke test phải gọi một route có dùng DB (Task 5 bước 3), và mỗi tuần nên xem trang Usage của Neon (Task 6).

---

## Task 0: Điều kiện trước khi chạm vào dịch vụ thật

- [ ] **Bước 1 [Người dùng]: chốt các quyết định D1–D10** ở cuối tệp này (tên dự án và địa chỉ, chấp nhận giới hạn gói free, có gửi mail không, có bật FCM không, nơi đặt APK…). D6 đã chốt.
- [x] **Bước 2 [Claude]: PR #73 (cuộc gọi, ICE/TURN) phải đã vào `main`.** Thiếu #73 thì `config.ts` không đọc `TURN_PROVIDER`/`HF_TOKEN`, và gọi qua 4G sẽ không có TURN.
  - Kiểm: `git grep -n "TURN_PROVIDER" origin/main -- apps/gateway/src/config.ts` có kết quả.
  - **Đã xong 02/12:** #73 đã gộp; đã gỡ `HF_TOKEN` và `HF_TURN_TTL_SEC` khỏi danh sách `RENDER_ONLY` trong `apps/gateway/test/render-blueprint.test.mjs`, rồi chạy `node --test test/render-blueprint.test.mjs` trong `apps/gateway`: xanh.
- [ ] **Bước 3 [Claude]: Dự án 4 Task 15–19 đã gộp vào `main`** (`docs/superpowers/plans/2026-11-25-ban-be.md`). Task 19 là bước nối toàn bộ và rà tổng, nên là mốc cuối trước khi triển khai.
  - Kiểm: dòng nhật ký của từng Task 15–19 đều ghi PR đã gộp.
- [ ] **Bước 4 [Claude]: `main` xanh toàn bộ.**
  - Kiểm: `corepack pnpm build`, `corepack pnpm test`, `corepack pnpm lint:boundaries` đều thoát mã 0. CI của commit cuối trên `main` đều xanh. Chạy skill `kiem-truoc-khi-gop` cho mốc này.
- [ ] **Bước 5 [Claude, cần đồng ý]: gắn tag mốc triển khai** lên đúng commit vừa kiểm.
  ```powershell
  git tag -a trien-khai-AAAAMMDD -m "Mốc triển khai đồ án" <commit>
  ```
  ```powershell
  git push origin trien-khai-AAAAMMDD
  ```
  - Kiểm: `git ls-remote --tags origin trien-khai-*` thấy tag. Mọi bước triển khai sau đó đều dùng **đúng commit của tag này**.
- [ ] **Bước 6 [Người dùng]: tạo khóa MỚI cho các dịch vụ AI và mail sẽ dùng trên Render** (xem Task 7). Nên làm **trước** khi điền vào Render: dán khóa đã lộ vào production rồi mới xoay thì phải nhập hai lần, và khóa cũ bị dùng lâu hơn.
- **Hoàn tác:** chưa thay đổi gì trên mạng.

## Task 1: Chạy migration lên Neon

**Tệp:** `apps/gateway/scripts/migrate-neon.ts`, `apps/gateway/src/services/deploy/migrateTarget.ts` (đã có).

- [ ] **Bước 1 [Người dùng]: tạo nhánh dự phòng trên Neon.** Vào Neon Console → project `becutit` → Branches → Create branch từ `main`, đặt tên `truoc-migrate-AAAAMMDD`. Gói free cho 10 nhánh, tạo xong ngay.
- [ ] **Bước 2 [Claude, cần đồng ý]: chỉ đọc trước.** Script đọc `NEON_DATABASE_URL` từ `~/.becutit/deploy.env`; Claude không mở tệp đó.
  ```powershell
  corepack pnpm --filter @vietlearning/gateway db:migrate:neon -- --check
  ```
  - Kết quả đúng: một dòng `Đích: host=ep-….aws.neon.tech db=…; journal có N migration`, rồi `Migration đã áp: 0/N`. Nếu DB đã từng được migrate thì là `N/N`. Không có chuỗi `postgres://` nào trong kết quả.
- [ ] **Bước 3 [Claude, cần đồng ý]: áp migration.**
  ```powershell
  corepack pnpm --filter @vietlearning/gateway db:migrate:neon
  ```
  - Kết quả đúng: `Đã áp migration.` rồi `Migration đã áp: N/N; số bảng public: ≥ 20`, mã thoát 0.
- [ ] **Bước 4 [Claude]: chạy lại `--check`.** Kết quả đúng: `N/N`, mã thoát 0. Ghi N và số bảng vào nhật ký.
- **Hoàn tác:** ở Neon Console, Restore nhánh `main` từ nhánh `truoc-migrate-…`, hoặc Reset from parent. Lần đầu (DB trống) thì có thể xóa và tạo lại nhánh `main`. Migration chỉ thêm, nên một Gateway cũ hơn vẫn chạy được trên DB mới.

## Task 2: Gateway trên Render (Blueprint)

**Tệp:** `render.yaml` (đã có).

**Biến môi trường.** Chỉ ghi **tên** biến. Giá trị nhập trong giao diện Render: Blueprint hỏi khi tạo; về sau sửa ở Service → Environment.

| Biến | Nguồn giá trị | Ghi chú |
|---|---|---|
| `JWT_SECRET`, `AUDIT_IP_SALT`, `AUTH_OTP_PEPPER`, `CHAT_BLOB_URL_SECRET` | Render tự sinh (`generateValue`) | ≥ 32 ký tự, mỗi khóa khác nhau. **Không** đổi `AUDIT_IP_SALT` về sau |
| `DATABASE_URL` | Neon Console → Connect → **tắt "Connection pooling"** để lấy chuỗi nối trực tiếp | Lý do dùng host trực tiếp (không `-pooler`): postgres-js dùng prepared statement, và Gateway tự migrate lúc mở DB |
| `CORS_ORIGIN` | `https://<dự án Pages>.pages.dev,https://localhost` | `https://localhost` là app Android. Không dùng `*` |
| `PUBLIC_BASE_URL` | `https://<dịch vụ>.onrender.com` | Để `audioUrl` trả về là địa chỉ đầy đủ |
| `GOOGLE_WEB_CLIENT_ID` | Google Cloud → Credentials → client **Web** | APK cũng gửi token có audience bằng client web (`packages/native/src/identity.ts`), nên không cần `GOOGLE_EXTRA_AUDIENCES` |
| `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_SMTP_USER`, `MAIL_SMTP_PASS` | Theo quyết định D3 | Mặc định đề xuất `MAIL_PROVIDER=none` (xem rủi ro R4) |
| `PUSH_PROVIDER` | `fcm` hoặc `none` (D4) | `fcm` cần thêm Secret File ở bước 3 |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `LLM_CHAIN`, `STT_CHAIN`, `VISION_CHAIN` | Khóa **mới** (Task 0 bước 4). Chuỗi dự phòng giống `~/.becutit/gateway.env` | Bỏ trống hết thì Gateway chạy bộ giả lập (AI trả lời mẫu) |
| `TURN_PROVIDER`, `HF_TOKEN`, `STUN_URLS`, `TURN_STATIC_URLS`, `TURN_STATIC_USER`, `TURN_STATIC_CREDENTIAL` | `TURN_PROVIDER=hf` + `HF_TOKEN` mới. Khi cần dự phòng: `static` + 3 biến Metered | Chỉ có tác dụng sau PR #73. Với `hf`, `TURN_MONTHLY_BUDGET_GB` ≤ 10 (mặc định 8) |
| `HF_TURN_TTL_SEC` | Đã ghi sẵn `600` trong `render.yaml` (không bí mật) | Thời gian sống của thông tin TURN cấp cho app (60–86400 giây, PR #73) |
| `SENTRY_DSN` (chỉ khi làm Task 9 mục B) | Trang dự án Sentry | Chưa có trong code; thêm khi làm Task 9 |

Các biến không bí mật đã ghi sẵn trong `render.yaml`: `NODE_ENV=production`, `AUTH_REQUIRED=true`, `CHAT_ENABLED=true`, `ADMIN_API_ENABLED=false`, `BLOB_DIR=/tmp/becutit-blobs`, trần tệp 200/300 MB, `FCM_SERVICE_ACCOUNT_FILE=/etc/secrets/fcm-service-account.json`. `PORT` do Render tự đặt, `config.ts` đọc được.

- [ ] **Bước 1 [Người dùng]: tạo Blueprint.** Render Dashboard → New → Blueprint → chọn repo `PhiHungVo00/CuTit`, nhánh `main` → Render đọc `render.yaml` và hiện dịch vụ `becutit-gateway`. Lúc này `CORS_ORIGIN` điền tạm `https://localhost`, Task 3 sẽ thêm địa chỉ Pages.
- [ ] **Bước 2 [Người dùng]: điền các biến `sync: false`** theo bảng trên. Dán từ trình quản lý mật khẩu hoặc từ trang của nhà cung cấp, **không** dán vào chat.
- [ ] **Bước 3 [Người dùng] (chỉ khi D4 = bật FCM): thêm Secret File.** Service → Environment → Secret Files → tên `fcm-service-account.json`, nội dung lấy từ tệp `~/.becutit/fcm-service-account.json` (người dùng tự mở và dán). Theo tài liệu Render, tệp này nằm ở `/etc/secrets/fcm-service-account.json` [N: cần đối chiếu lại trang Render].
- [ ] **Bước 4 [Người dùng]: triển khai đúng commit của tag mốc** (Task 0 bước 5). Bấm Apply ở Blueprint. Nếu bản Render đang build không phải commit của tag, vào Manual Deploy → **Deploy a specific commit** và dán mã commit của tag. Bước build khoảng 3–6 phút.
  - Kiểm (người dùng xem tab Logs): có dòng build `turbo run build` thành công, sau đó có `Gateway running on port 10000` (hoặc cổng Render gán) kèm `"authRequired":true`. Nếu có dòng `Cấu hình Gateway không hợp lệ` thì đọc tên biến được báo và sửa.
- [ ] **Bước 5 [Claude]: kiểm healthcheck** (gọi một địa chỉ công khai, không cần đăng nhập).
  ```powershell
  Invoke-RestMethod https://<dịch vụ>.onrender.com/healthz
  ```
  - Kết quả đúng: `status = healthy`. Lần gọi đầu có thể chậm tới khoảng 1 phút nếu Gateway đang ngủ.
- [ ] **Bước 6 [Claude]: kiểm CORS cho app Android.**
  ```powershell
  (Invoke-WebRequest -Method Options -Uri https://<dịch vụ>.onrender.com/v1/auth/guest -Headers @{ Origin = 'https://localhost'; 'Access-Control-Request-Method' = 'POST' }).Headers['Access-Control-Allow-Origin']
  ```
  - Kết quả đúng: `https://localhost`. Thử thêm `Origin = 'https://evil.example'`: không có header này.
- [ ] **Bước 7 [Claude]: ghi URL thật của dịch vụ vào nhật ký.** Render có thể thêm đuôi vào tên nếu `becutit-gateway` đã có người dùng.
- **Hoàn tác:**
  - Bản triển khai hỏng: Service → Events → chọn bản trước → **Rollback**.
  - Muốn dừng hẳn: Settings → **Suspend** (giữ cấu hình), hoặc Delete service.
  - Biến nhập sai: sửa ở Environment rồi Save; Render tự triển khai lại.

## Task 3: Web (PWA) trên Cloudflare Pages

**Tệp:** `apps/host-shell/public/_headers` (đã có).

**Cấu hình build trên Pages** (Workers & Pages → Create → Pages → Connect to Git):

| Mục | Giá trị |
|---|---|
| Production branch | `main` |
| Root directory | để trống (gốc repo, vì host cần build `packages/*` trước) |
| Build command | `corepack pnpm install --frozen-lockfile && corepack pnpm turbo run build --filter=@vietlearning/host-shell...` |
| Build output directory | `apps/host-shell/dist` |
| Biến build (Production) | `NODE_VERSION=24`, `VITE_GATEWAY_URL=https://<dịch vụ>.onrender.com`, `VITE_GOOGLE_WEB_CLIENT_ID=<client web>`, `VITE_CHAT_ENABLED=true` |
| Preview deployments | Đề xuất **tắt** (Settings → Builds → Branch control: chỉ `main`), vì bản xem trước không qua được CORS |

`VITE_*` là giá trị **công khai**, nằm trong mã JavaScript gửi tới trình duyệt. Không bao giờ đặt khóa bí mật vào biến `VITE_*` (Nguyên tắc 2). WebSocket tự đổi `https` thành `wss` (`packages/api-client/src/social/ws.ts`: `wsUrlFromBase`).

- [ ] **Bước 1 [Claude]: build thử trên máy với cấu hình y hệt Pages** để biết trước lỗi.
  ```powershell
  $env:VITE_GATEWAY_URL='https://<dịch vụ>.onrender.com'; $env:VITE_CHAT_ENABLED='true'; corepack pnpm turbo run build --filter=@vietlearning/host-shell...
  ```
  - Kiểm: `Test-Path apps/host-shell/dist/404.html` ra `False` (giữ chế độ SPA). `Test-Path apps/host-shell/dist/_headers` ra `True`. `Test-Path apps/host-shell/dist/sw.js` ra `True`.
  - Kiểm: `corepack pnpm --filter @vietlearning/host-shell size` xanh (ngân sách gói đầu).
- [ ] **Bước 2 [Người dùng]: tạo dự án Pages** theo bảng trên, với tên đã chốt ở D1. Kết quả: `https://<dự án>.pages.dev`.
  - Phương án dự phòng (D7): nếu image build của Pages không chạy được pnpm 12.9.1, Claude build trên máy (bước 1) rồi người dùng tự đăng nhập Wrangler và chạy:
    ```powershell
    npx wrangler@4 pages deploy apps/host-shell/dist --project-name <dự án>
    ```
- [ ] **Bước 3 [Claude]: kiểm SPA, header và manifest.**
  ```powershell
  (Invoke-WebRequest https://<dự án>.pages.dev/hoc/khong-co-that).StatusCode
  ```
  - Kết quả đúng: `200`, nội dung là `index.html`.
  - Một tệp trong `/assets/` có `Cache-Control` chứa `immutable`. `/manifest.webmanifest` ra 200.
- [ ] **Bước 4 [Người dùng]: thêm origin của Pages vào Gateway.** Ở Render, đặt `CORS_ORIGIN=https://<dự án>.pages.dev,https://localhost` rồi Save (Render tự triển khai lại).
  - Kiểm [Claude]: lặp lại lệnh của Task 2 bước 6 với `Origin = 'https://<dự án>.pages.dev'`, kết quả là đúng origin đó.
- [ ] **Bước 5 [Người dùng]: Google OAuth.** Google Cloud → APIs & Services → Credentials → client **Web** → Authorized JavaScript origins → thêm `https://<dự án>.pages.dev` → Save.
  - Màn đồng ý OAuth để ở chế độ **Testing**, và thêm Gmail của người thử vào Test users. Lý do: miền chung `pages.dev` không xác minh thương hiệu được. Client Android không cần sửa (dùng SHA-1 đã đăng ký).
  - Kiểm [Người dùng + Claude]: mở web, bấm Đăng nhập Google, đăng nhập được. Có thể mất tới vài phút sau khi Save.
- [ ] **Bước 6 [Claude]: PWA.** Mở trang bằng trình duyệt sẵn có (Claude_Browser), DevTools → Application: Service Worker ở trạng thái activated, Manifest không có lỗi. Tải lại khi đã tắt mạng: vẫn mở được màn chính.
- **Hoàn tác:**
  - Pages → Deployments → bản trước → **Rollback to this deployment**.
  - Xóa origin vừa thêm ở Google, sửa lại `CORS_ORIGIN` ở Render.
  - Xóa dự án Pages thì địa chỉ `*.pages.dev` được giải phóng.

## Task 4: APK release ký bằng keystore chung, trỏ Gateway thật

**Tệp sẽ sửa:** `apps/host-shell/android/app/build.gradle`, `apps/host-shell/scripts/build-apk.ps1`, `docs/van-hanh/PHAT-HANH-BAN-MOI.md`. Việc này đụng native Android, nên phải qua `kien-truc` rà và skill `thu-tren-emulator`.

**Thời điểm:**
- Phần code ký (bước 1–5) làm được bất cứ lúc nào.
- **APK cuối để phát** (bước 6–7) chỉ build **sau khi** Dự án 4 Task 11, 15, 16 đã gộp, và build từ commit của tag mốc.

**Interfaces**
- Gradle đọc tệp cấu hình ký theo thứ tự: biến môi trường `BECUTIT_SIGNING_PROPS`, nếu không có thì `${user.home}/.becutit/signing/android-signing.properties`.
  - Có tệp: tạo `signingConfigs.release` và gắn vào `buildTypes.release`.
  - **Không có tệp** (CI, máy khác): giữ nguyên hành vi hiện tại, xuất bản release **chưa ký**, build không lỗi.
- Tên các khóa trong tệp `.properties` lấy theo `~/.becutit/signing/*.md` (tài liệu không bí mật đi kèm keystore). Claude chỉ đọc tệp `.md` đó, **không** mở `.properties`. Đường dẫn `.jks` trong tệp được hiểu là tương đối với thư mục chứa tệp `.properties`.
- `build-apk.ps1 -Release`: nếu có `app-<flavor>-release.apk` (đã ký) thì dùng tệp đó, nếu không thì dùng `…-release-unsigned.apk` và in cảnh báo "chưa ký".

- [ ] **Bước 1 [Claude]: ghi kết quả kiểm "đỏ".** Chạy `build-apk.ps1 -Release` với `VITE_GATEWAY_URL` là Gateway thật (đặt trong `apps/host-shell/.env.production.local`; tệp này đã được `.gitignore` chặn qua `.env.*.local`). Hiện tại chỉ ra `app-play-release-unsigned.apk`, và `apksigner verify` báo chưa ký. Ghi lại kết quả.
- [ ] **Bước 2 [Claude]: viết khối `signingConfigs`** theo Interfaces. Không in mật khẩu ra log Gradle.
- [ ] **Bước 3 [Claude]: sửa `build-apk.ps1`** để chọn đúng tệp APK đã ký.
- [ ] **Bước 4 [Claude]: kiểm chữ ký.**
  ```powershell
  & "$env:ANDROID_HOME\build-tools\<bản mới nhất>\apksigner.bat" verify --print-certs apps/host-shell/android/app/build/outputs/apk/play/release/app-play-release.apk
  ```
  - Kết quả đúng: `Verified`, và dòng `SHA-1 digest` khớp SHA-1 đã đăng ký (lấy từ tài liệu `.md` trong thư mục signing hoặc nhật ký GG-1). Lệnh này chỉ in chứng chỉ công khai.
- [ ] **Bước 5 [Claude]: kiểm CI không gãy.** Giả lập máy không có tệp ký bằng cách trỏ biến môi trường tới một tệp không tồn tại (không đổi tên hay động vào thư mục signing thật):
  ```powershell
  $env:BECUTIT_SIGNING_PROPS='C:\khong-co.properties'
  ```
  Chạy `build-apk.ps1 -Release`: build vẫn xong, ra tệp `-unsigned`, có cảnh báo.
- [ ] **Bước 6 [Claude]: thử trên AVD** (skill `thu-tren-emulator`): cài APK đã ký, mở app, tạo tài khoản khách qua Gateway thật, đăng nhập Google, mở chat. Không có lỗi CORS trong `chrome://inspect` (bản release tắt debug WebView, nên kiểm bằng hành vi trên màn hình).
- [ ] **Bước 7 [Người dùng]: chốt nơi phát APK (D5).** Đề xuất GitHub Releases của repo công khai: không giới hạn 25 MiB/tệp như Pages. Nếu bật tự cập nhật (flavor `apk`), `APK_DOWNLOAD_HOSTS` ở cả Gateway và lúc build phải là host đó.
- [ ] **Bước 8 [Claude]: commit** `build.gradle`, `build-apk.ps1`, tài liệu. **Không** commit `.properties`, `.jks`, `.env.production.local`. Kiểm bằng `git status --short`: không có các tệp đó.
- **Hoàn tác:** revert commit Gradle. APK đã phát thì gỡ khỏi Releases. Keystore không đổi, nên bản sau vẫn cập nhật đè lên được.

## Task 5: Smoke test sau triển khai

Đặt `$G='https://<dịch vụ>.onrender.com'` và `$W='https://<dự án>.pages.dev'`. Các bước 1–7 là **[Claude]**: chỉ tạo **tài khoản khách thử**, rồi xóa ngay ở bước 7.

- [ ] **Bước 1: healthz.** `Invoke-RestMethod "$G/healthz"` ra `healthy`.
- [ ] **Bước 2: tạo tài khoản khách.**
  ```powershell
  $t = Invoke-RestMethod -Method Post "$G/v1/auth/guest"
  ```
  - Kết quả đúng: có `accessToken`, `refreshToken`, `recoveryCode`. Không in các giá trị này ra nhật ký.
- [ ] **Bước 3: route có dùng DB** (bắt rủi ro số 5 ở mục "Điểm cần rà kỹ").
  ```powershell
  Invoke-RestMethod "$G/v1/me" -Headers @{ Authorization = "Bearer $($t.accessToken)" }
  ```
  - Kết quả đúng: 200 kèm hồ sơ. Không gửi token thì ra 401.
- [ ] **Bước 4: đồng bộ.** `POST $G/v1/sync` với thân rỗng hợp lệ theo `packages/contracts` (lấy mẫu từ `apps/gateway/test/sync*.test.mjs`): ra 200. Gọi lại: kết quả giống nhau.
- [ ] **Bước 5: WebSocket.** Chạy trong `apps/gateway`, vì `ws` là devDependency ở đó: một script `.mjs` ngắn mở `wss://<dịch vụ>.onrender.com/ws`, rồi gửi khung xác thực theo `packages/api-client/src/social/ws.ts`.
  - Kết quả đúng: sự kiện `open` (đã nâng cấp 101), sau đó server không đóng với mã 4401.
  - Nếu ra 404 thì `CHAT_ENABLED` chưa bật.
- [ ] **Bước 6: làm mới token.** `POST $G/v1/auth/refresh` với `refreshToken` ra cặp token mới. Dùng lại token cũ thì ra 401.
- [ ] **Bước 7: xóa tài khoản.** `DELETE $G/v1/me` kèm token ra 2xx. Sau đó `GET /v1/me` ra 401.
- [ ] **Bước 8 [Claude + Người dùng]: khởi động nguội.** Để Gateway không có truy cập hơn 15 phút, rồi mở app web.
  - Kết quả đúng: app hiện trạng thái đang kết nối hoặc lỗi kèm nút thử lại, không treo. Khoảng 1 phút sau dùng được bình thường. Ghi thời gian đánh thức.
- [ ] **Bước 9 [Người dùng, 2 máy]: chat và gọi.**
  - Hai tài khoản trên hai máy (web + APK) kết bạn bằng handle, nhắn chữ, gửi ảnh.
  - Gọi thoại khi **một máy dùng 4G**: TURN (hf) được dùng, nghe được hai chiều. Có thể kiểm thêm ở `chrome://webrtc-internals` trên bản web: cặp ICE thắng có loại `relay`.
  - Sau một lần Render triển khai lại, ảnh cũ hiện "không tải được" và màn hình không vỡ (rủi ro số 3).
- [ ] **Bước 10 [Người dùng]: đăng nhập Google** trên web và trên APK đều được. Nếu bật mail (D3): nhận được thư OTP.
- [ ] **Bước 11 [Claude]: rà nhật ký.** Người dùng chép giúp đoạn log Render quanh thời điểm thử. Claude rà: không có stack trace, không có token hay chuỗi nối trong log.
- [ ] **Bước 12 [Người dùng + Claude, cần đồng ý]: thử khôi phục sao lưu Neon một lần** ("sao lưu chưa thử khôi phục = chưa có sao lưu", `docs/van-hanh/BACKUP.md`).
  1. [Người dùng] Neon Console → Branches → Create branch từ `main` tại **một thời điểm trước đó** (point-in-time), đặt tên `thu-khoi-phuc-AAAAMMDD`. Gói free chỉ giữ lịch sử ngắn [?: kiểm số giờ hiện tại trên trang Neon].
  2. [Claude] Chạy `--check` với chuỗi nối của **nhánh thử**. Người dùng đặt chuỗi đó vào biến môi trường trong cửa sổ PowerShell của mình, không dán vào chat:
     ```powershell
     corepack pnpm --filter @vietlearning/gateway db:migrate:neon -- --check
     ```
     Kết quả đúng: `N/N` và số bảng giống nhánh `main`.
  3. [Người dùng] **Xóa nhánh thử** (nó chứa dữ liệu người dùng thật).
  - Ghi vào nhật ký: thời điểm khôi phục, kết quả, đã xóa nhánh. Muốn thử theo lớp 2 (`pg_dump` + `db:restore-test`) thì làm theo `BACKUP.md`; cần cài `pg_dump` 17 trên máy.
- **Hoàn tác:** smoke test chỉ tạo dữ liệu thử và đã xóa ở bước 7. Bước nào đỏ thì quay về Task tương ứng, hoặc dùng Rollback của Task 2/3.

## Task 6: Giới hạn gói miễn phí, theo dõi và phương án hạ cấp

| # | Giới hạn | Hệ quả | Theo dõi | Phương án |
|---|---|---|---|---|
| R1 | Render free ngủ sau 15 phút, đánh thức khoảng 1 phút [N: render.com/docs/free, đối chiếu lại] | Lần mở đầu chậm. WebSocket rớt khi ngủ, nên tin nhắn tới lúc Gateway ngủ chỉ được bù khi mở lại (đã có `afterSeq`). Không có thông báo đẩy khi Gateway ngủ | Ghi thời gian đánh thức ở Task 5 bước 8 | Buổi demo: mở app 2 phút trước để đánh thức. Không dùng dịch vụ ping 24/7 (đốt 750 giờ/tháng và lách điều khoản). Cần luôn thức thì chuyển gói trả phí nhỏ (~7 USD/tháng [?]), phải có người dùng đồng ý |
| R2 | Đĩa tạm | Ảnh/giọng chat và tệp góp ý mất khi khởi động lại | Task 5 bước 9 | Chấp nhận cho đồ án. Muốn bền: viết `BLOB_PROVIDER=r2` (Cloudflare R2 có thể đòi thẻ như Realtime TURN [?]). Đây là việc riêng, cần duyệt |
| R3 | Neon free: 100 CU-giờ/tháng, 0,5–1 GB [N, đối chiếu neon.com] | Hết giờ thì DB ngừng tới tháng sau | Neon Console → Usage, mỗi tuần | Gateway mở pool `max: 10` và không đặt `idle_timeout`: khi Render đang thức, kết nối mở có thể giữ compute không ngủ [?]. Nếu Usage tăng nhanh thì thêm `idle_timeout` cho postgres-js (việc riêng, `sua-nho`) |
| R4 | Render free có thể chặn cổng SMTP ra ngoài (25/465/587) [?: chưa kiểm, mở trang Render trước khi chọn] | `MAIL_PROVIDER=gmail-smtp` không gửi được thư | Thử ở Task 5 bước 10 | Đồ án: `MAIL_PROVIDER=none` (quên mật khẩu dùng mã khôi phục/mã dự phòng). Muốn có mail: nhà cung cấp gửi qua HTTPS (vd. Resend) là việc code riêng |
| R5 | TURN hf khoảng 10 GB/tháng (Gateway giữ ngân sách 8 GB) | Hết ngân sách thì gọi qua 4G không trung chuyển được | Log cảnh báo 70% của Gateway | Đổi `TURN_PROVIDER=static` (Metered) |
| R6 | Hạn mức AI miễn phí của nhà cung cấp | Trần chung `GLOBAL_MAX_*` trả 429 `scope: global` | Log Gateway | Giữ chuỗi dự phòng. Hạ `MAX_CHAT_TURNS_PER_DAY` nếu cần |
| R7 | Pages: 500 lượt build/tháng, 25 MiB/tệp | Đủ cho đồ án | — | APK không đặt trên Pages (D5) |
| R8 | Pháp lý: DB và Gateway ở Singapore là luồng dữ liệu ra nước ngoài | Phạm vi đồ án: ghi rõ trong trang quyền riêng tư là bản thử nghiệm | — | Trước khi có người dùng thật ngoài lớp: xem `docs/phap-ly/` và `DE-XUAT-TRIEN-KHAI.md` mục 4 |

- [ ] **[Claude]:** sau Task 5, thêm vào `docs/van-hanh/CHECKLIST-PHAT-HANH.md` một mục "Bản đồ án trên gói free": URL thật, nơi xem Usage, cách đánh thức trước buổi demo.
- [ ] **[Người dùng]:** đặt lịch tự nhắc mỗi tuần xem Neon Usage. Muốn tự động hóa thì phải xin phép riêng (`/schedule`).

## Task 7: Dọn bí mật: xoay các khóa đã lộ

Các khóa sau đã từng lộ (xuất hiện ngoài kho bí mật). Chúng phải được thay bằng khóa mới, và khóa cũ phải bị **thu hồi**. Mọi thao tác trên trang nhà cung cấp là **[Người dùng]**. Claude chỉ hướng dẫn và kiểm hành vi, không bao giờ xem giá trị.

| Khóa | Dùng ở | Tạo mới tại | Thu hồi khóa cũ |
|---|---|---|---|
| Groq API key (`GROQ_API_KEY`) | Render + `~/.becutit/gateway.env` | console.groq.com → API Keys | Xóa khóa cũ cùng trang |
| OpenRouter key (`OPENROUTER_API_KEY`) | như trên | openrouter.ai → Keys | Disable/Delete khóa cũ |
| Mật khẩu ứng dụng Gmail (`MAIL_SMTP_PASS`) | như trên (nếu D3 bật mail) | myaccount.google.com → Bảo mật → Mật khẩu ứng dụng | Thu hồi mật khẩu ứng dụng cũ |
| Token Hugging Face (`HF_TOKEN`) | như trên | huggingface.co → Settings → Access Tokens (chỉ cấp quyền tối thiểu cần cho TURN) | Invalidate/Delete token cũ |
| Mật khẩu Metered (`TURN_STATIC_CREDENTIAL`, đăng nhập Metered) | như trên (dự phòng TURN) | dashboard Metered: đổi mật khẩu tài khoản và tạo credential TURN mới | Xóa credential cũ |

Thứ tự cho mỗi khóa (để không có lúc nào dịch vụ bị gián đoạn):
- [ ] **Bước 1 [Người dùng]:** tạo khóa mới.
- [ ] **Bước 2 [Người dùng]:** dán khóa mới vào Render Environment và vào `~/.becutit/gateway.env` trên máy (người dùng tự sửa tệp).
- [ ] **Bước 3 [Claude]:** kiểm khóa mới chạy được, bằng hành vi chứ không in khóa:
  - AI: chạy `node apps/gateway/scripts/ai-chain-smoke.mjs` trên máy, hoặc một lượt chat thật ở bản web. Kết quả đúng là câu trả lời không phải bộ giả lập (`mock: false`).
  - TURN: lặp lại Task 5 bước 9.
- [ ] **Bước 4 [Người dùng]:** thu hồi khóa cũ.
- [ ] **Bước 5 [Claude]:** kiểm khóa cũ đã chết, nếu nhà cung cấp cho kiểm mà không cần dán khóa vào chat. Nếu không kiểm được thì ghi "chưa kiểm" vào nhật ký.
- [ ] **Bước 6 [Claude]:** quét repo xem có bí mật nào lọt vào không.
  ```powershell
  git log -p --all -S "gsk_" --oneline | Select-Object -First 5
  ```
  Lặp lại với `sk-or-`, `hf_`. Kết quả đúng: không có dòng nào. Nếu có thì báo người dùng ngay (khóa trong lịch sử git công khai coi như đã lộ vĩnh viễn; thu hồi là đủ, không cần viết lại lịch sử).
- **Hoàn tác:** chưa thu hồi khóa cũ thì có thể dán lại khóa cũ. Đã thu hồi thì tạo khóa khác.

## Task 8: Lặp lại sau mỗi đợt gộp code (sau lần triển khai đầu)

Mỗi lần muốn đưa bản mới lên, làm đủ các bước sau theo đúng thứ tự. Render đã tắt tự triển khai, nên nếu không ai bấm thì không có gì thay đổi.

- [ ] **Bước 1 [Claude]: chọn mốc.** `main` xanh (skill `kiem-truoc-khi-gop`), rồi gắn tag mới `trien-khai-AAAAMMDD[-n]` (như Task 0 bước 5, cần đồng ý).
- [ ] **Bước 2 [Claude]: đối chiếu biến môi trường.**
  ```powershell
  git diff <tag cũ> <tag mới> -- .env.example apps/gateway/src/config.ts render.yaml
  ```
  - Có biến mới thì lập danh sách gồm tên, có bí mật hay không, giá trị đề xuất cho production. Biến không bí mật thì thêm `value:` vào `render.yaml`. Biến bí mật thì thêm `sync: false` vào `render.yaml`, và người dùng nhập giá trị ở Render Environment.
  - `render-blueprint.test.mjs` sẽ báo đỏ nếu `render.yaml` khai một tên mà Gateway không biết.
  - Biến bắt buộc ở production (như các khóa ≥ 32 ký tự) mà thiếu thì Gateway không khởi động. Phải đặt **trước** bước 4.
- [ ] **Bước 3 [Claude, cần đồng ý]: chạy migration mới lên Neon TRƯỚC khi bật bản mới.** Có migration mới khi `git diff --stat <tag cũ> <tag mới> -- apps/gateway/drizzle` có tệp `.sql` mới.
  - [Người dùng] Tạo nhánh dự phòng như Task 1 bước 1.
  - [Claude] Chạy `db:migrate:neon -- --check` (ra `cũ/N`), rồi `db:migrate:neon`, rồi `--check` lại (ra `N/N`).
  - Migration chỉ thêm (tương thích ngược một bản), nên Gateway cũ vẫn chạy được trong lúc chờ bước 4.
- [ ] **Bước 4 [Người dùng]: Manual Deploy → Deploy a specific commit** = commit của tag mới.
- [ ] **Bước 5 [Claude]: smoke test rút gọn.** Task 5 bước 1–3, 5, 7. Có đổi giao diện thì Pages cũng triển khai lại đúng commit đó (Pages → Deployments → Retry/Create deployment, hoặc Wrangler).
- [ ] **Bước 6 [Claude]: ghi nhật ký** gồm tag, số migration, biến mới, kết quả smoke test.
- **Hoàn tác:** Render Rollback về bản trước. DB không cần quay lại, vì migration tương thích ngược. Nếu buộc phải quay lại DB, khôi phục từ nhánh dự phòng (Task 1).

## Task 9 (tùy chọn, không tốn tiền): theo dõi và báo lỗi

### A. UptimeRobot gọi `/healthz` mỗi 5 phút

Ích lợi: gửi email khi Gateway sập, và giữ Render không ngủ. **Cân nhắc trước khi bật:**
- **Giờ chạy của Render free.** Render free có trần giờ chạy mỗi tháng cho cả workspace; tài liệu 21/11 ghi 750 giờ [N, đối chiếu lại render.com/docs/free trước khi bật]. Ping 24/7 tốn khoảng 744 giờ/tháng: vừa đủ cho **một** dịch vụ, gần như không còn dư. Hết giờ thì dịch vụ dừng tới đầu tháng sau. Ngoài ra, giữ thức bằng ping có thể trái điều khoản gói free [?: đọc điều khoản Render].
- **Giờ tính toán của Neon.** Gateway luôn thức thì pool postgres-js (`max: 10`, không có `idle_timeout`) có thể giữ kết nối mở, làm Neon không ngủ. Khi đó 0,25 CU × 744 giờ ≈ 186 CU-giờ, vượt 100 CU-giờ của gói free [?: Neon có tính kết nối rảnh là "đang hoạt động" hay không, cần kiểm]. Vì vậy, **trước khi bật ping 24/7**, thêm `idle_timeout` cho postgres-js trong `apps/gateway/src/db/client.ts` (việc `sua-nho`, có test), rồi theo dõi Neon Usage 2–3 ngày.
- **Đề xuất:** chỉ bật kiểu "báo sập" với khoảng cách ≥ 20 phút (Render vẫn ngủ được), **hoặc** chỉ bật 5 phút trong các ngày demo hay chấm đồ án.

Các bước:
- [ ] [Người dùng] Đăng ký UptimeRobot (gói Free), New monitor → HTTP(s) → URL `https://<dịch vụ>.onrender.com/healthz` → khoảng cách theo quyết định ở trên → cảnh báo qua email của người dùng.
- [ ] [Claude] Ghi URL monitor (không ghi email) vào `docs/van-hanh/CHECKLIST-PHAT-HANH.md`. Kiểm: trang UptimeRobot hiện "Up".
- **Hoàn tác:** Pause hoặc Delete monitor.

### B. Sentry gói miễn phí (báo lỗi)

Code hiện **chưa có** Sentry, nên đây là một việc code riêng, đi qua brainstorm/spec ngắn.
- [ ] [Người dùng] Đăng nhập Sentry, đồng ý điều khoản, tạo hai dự án (Node cho Gateway, React cho web) ở gói Developer (free).
- [ ] [Claude] Khai báo DSN **chỉ qua biến môi trường, không commit**:
  - `SENTRY_DSN` cho Gateway, đặt ở Render với `sync: false`.
  - `VITE_SENTRY_DSN` cho web/APK, đặt ở biến build của Pages và ở `.env.production.local`.
  - DSN phía trình duyệt về bản chất là công khai (nằm trong JS), nhưng vẫn không ghi vào repo để đổi được theo môi trường.
- [ ] [Claude] Bắt buộc lọc dữ liệu cá nhân trước khi gửi (`beforeSend`): bỏ nội dung chat/giọng, token, IP; `sendDefaultPii: false`. Đây là luồng dữ liệu ra nước ngoài (`DE-XUAT-TRIEN-KHAI.md` mục 4).
- [ ] [Claude] SDK web phải nạp lười để không vượt `size-limit` của gói đầu. Đo bằng `corepack pnpm --filter @vietlearning/host-shell size`.
- **Hoàn tác:** xóa biến DSN thì SDK không gửi gì; gỡ gói nếu không dùng.

## Hướng mở rộng (ghi lại, KHÔNG làm bây giờ)

- **Chạy nhiều máy chủ Gateway.** Hiện chat/gọi dựa vào `RealtimeBus` (`apps/gateway/src/services/realtime/RealtimeBus.ts`) chạy trong bộ nhớ của một tiến trình. Khi cần ≥ 2 bản, viết thêm một bản `RealtimeBus` dùng:
  - **Neon Postgres `LISTEN/NOTIFY`**: không thêm dịch vụ; nhưng cần kết nối trực tiếp luôn mở, nên Neon không ngủ được và tốn CU-giờ; hoặc
  - **Redis miễn phí** (vd. gói free của một nhà cung cấp Redis có sẵn; hạn mức cần kiểm khi chọn).
- Kéo theo: ngân sách TURN và hạn mức đang giữ trong bộ nhớ cũng phải chuyển sang nơi dùng chung. Chỉ làm khi có số đo cho thấy cần.

## Nền tảng sinh viên (để người dùng cân nhắc, chưa xác minh)

Chỉ liệt kê. Mọi điều kiện và số liệu đều **phải đọc lại trang chính thức** trước khi dùng; không có con số nào ở đây được khẳng định.

| Chương trình | Có thể giúp gì | Điều kiện cần xác minh |
|---|---|---|
| **GitHub Student Developer Pack** | Gói quà từ nhiều nhà cung cấp (có thể có tín dụng cloud, tên miền miễn phí một năm, công cụ theo dõi lỗi…) | Xác minh tư cách sinh viên bằng email trường hoặc giấy tờ; danh sách ưu đãi thay đổi theo thời gian; ưu đãi tên miền và tín dụng có hạn dùng; một số ưu đãi đòi thẻ |
| **Azure for Students** | Tín dụng Azure dùng thử cho sinh viên (có thể chạy Gateway không ngủ, Postgres, Redis) | Xác minh sinh viên; số tín dụng, thời hạn, có cần thẻ không, vùng Singapore có dùng được không; hết tín dụng thì dịch vụ dừng hay tính tiền |

Nếu dùng: đây là đổi nền tảng (Render → Azure), cần quyết định riêng. Phải cập nhật lại kế hoạch này và mục pháp lý về luồng dữ liệu.

---

## Quyết định cần người dùng chốt

| # | Câu hỏi | Đề xuất |
|---|---|---|
| D1 | Tên dự án Pages và dịch vụ Render (quyết định địa chỉ `https://<tên>.pages.dev`, `https://<tên>.onrender.com`) | `becutit` (Pages) và `becutit-gateway` (Render) |
| D2 | Chấp nhận giới hạn của gói free (ngủ 15 phút, ảnh chat mất khi khởi động lại) cho đồ án? | Đồng ý. Trước buổi demo thì đánh thức Gateway |
| D3 | Có gửi mail OTP không? | `MAIL_PROVIDER=none` (R4). Bật lại khi đã kiểm Render cho SMTP, hoặc khi có nhà cung cấp gửi qua HTTPS |
| D4 | Bật thông báo đẩy FCM trên Render? (cần dán tệp khóa dịch vụ vào Secret Files) | Bật, vì đã có Firebase. Lưu ý: không đẩy được khi Gateway đang ngủ |
| D5 | Phát APK ở đâu? | GitHub Releases của repo (flavor `apk`, tự cập nhật) |
| D6 | Tự triển khai khi có commit mới vào `main`? | **Đã chốt 02/12: TẮT**, chỉ triển khai thủ công từ tag đã kiểm (Task 8) |
| D9 | UptimeRobot: 5 phút 24/7, hay chỉ báo sập (≥ 20 phút)? | Chỉ báo sập; 5 phút chỉ vào ngày demo (Task 9 A) |
| D10 | Làm Sentry ngay trong đợt triển khai, hay sau? | Sau buổi triển khai đầu (là việc code riêng) |
| D7 | Nếu Pages không build được bằng pnpm 12: dùng phương án build trên máy rồi đẩy bằng Wrangler? | Có. Người dùng tự đăng nhập Wrangler một lần |
| D8 | Tạo khóa mới cho AI/mail/TURN **trước** khi điền vào Render (thay vì triển khai bằng khóa cũ rồi mới xoay)? | Có. Một lần nhập, khóa lộ bị thu hồi sớm hơn |

## Thứ tự thực hiện

1. **Chuẩn bị** (trước khi chạm vào dịch vụ thật):
   - Gộp PR #73.
   - Làm xong Dự án 4 Task 15–19.
   - Song song, phần code ký APK (Task 4 bước 1–5) làm trong một phiên riêng được, vì không đụng tệp của Dự án 4.
2. **Triển khai thật, một lần**, từ tag mốc, theo thứ tự: Task 0 → Task 1 → Task 2 → Task 3 → Task 5 (bước 1–8, 12) → Task 4 (bước 6–8, APK cuối) → Task 5 (bước 9–11) → Task 7 → Task 6.
3. **Về sau:**
   - Mỗi đợt gộp code: Task 8.
   - Tùy chọn: Task 9.

Mỗi Task kết thúc bằng một dòng nhật ký và báo cáo theo mẫu giai đoạn 9 (AGENTS.md mục 6).
