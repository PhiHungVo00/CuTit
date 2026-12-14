# Bàn giao cho Codex — Bé Cu Tít (Học Tiếng Việt Cùng Bé Cu Tít)

> Viết ngày 05/12/2026, cập nhật 06/12 theo mã trên `main` sau PR #111.
> Repo **công khai**: không bao giờ ghi khóa, mật khẩu hay thông tin riêng vào tệp nào trong repo.

## 1. Đọc gì trước

1. `AGENTS.md`: luật kiến trúc và cấu trúc monorepo. Trong mục 5, chỉ bảng chia model/agent và cách mở "phiên con" là riêng của Claude. Các luật khác ở mục đó vẫn áp dụng: không gì vào `main` khi chưa qua `kiem-truoc-khi-gop`; việc đụng DB, đăng nhập, native Android, pháp lý phải được rà kiến trúc; việc gì cũng ghi nhật ký; có ý hay hơn đề xuất của người dùng thì nói ra kèm lý do.
2. `README.md` (sơ đồ thư mục) và `docs/README.md` (bản đồ tài liệu).
3. `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`: mục 0, dòng mới nhất ở trên. Mục 5 ("Việc còn lại") có nhiều dòng **đã cũ**, đừng tin nếu chưa kiểm lại.

Người dùng không phải lập trình viên chuyên nghiệp: trả lời bằng tiếng Việt dễ hiểu. Dự án chỉ phục vụ đồ án môn SE405.R11 (đã bỏ ý định đưa lên Google Play).

## 2. Cài, chạy, kiểm

Cần Node 20 trở lên (máy dev dùng 24) và pnpm qua Corepack (phiên bản ghim trong `package.json`).

```bash
corepack pnpm install
corepack pnpm --parallel --filter @vietlearning/host-shell --filter @vietlearning/gateway dev
corepack pnpm build                  # build + kiểm kiểu
git checkout -- AGENTS.md            # nếu turbo tự sửa AGENTS.md thì bỏ thay đổi đó
corepack pnpm test
corepack pnpm lint:boundaries
corepack pnpm --filter @vietlearning/host-shell size
```

e2e (Gateway thật dùng PGlite tự chạy kèm; cần Chrome đã cài trên máy):

```bash
VITE_GATEWAY_URL=http://localhost:4000 corepack pnpm --filter @vietlearning/host-shell build
corepack pnpm --filter @vietlearning/host-shell e2e
```

Trên PowerShell đặt biến trước: `$env:VITE_GATEWAY_URL='http://localhost:4000'`. Đổi cổng bằng `E2E_PORT`, `E2E_GATEWAY_PORT` (cổng trong lúc build phải khớp).

- **Muốn chắc kết quả test là mới** (không lấy cache): `corepack pnpm exec turbo run test --force --concurrency=2`.
- **Cấu hình:** tên biến xem `.env.example`. Khóa thật đặt ở `~/.becutit/gateway.env` (Windows: `%USERPROFILE%\.becutit\gateway.env`), ngoài repo. Không có khóa AI thì Gateway dùng bộ giả lập.
- **CSDL:** không có `DATABASE_URL` thì dùng PGlite.
- **Android:** `corepack pnpm --filter @vietlearning/host-shell android:apk:win` (cần JDK 21 và Android SDK). Cách thử trên máy ảo: `.claude/skills/thu-tren-emulator/SKILL.md`.
- **Quy trình trước khi gộp:** `.claude/skills/kiem-truoc-khi-gop/SKILL.md`. Các tệp trong `.claude/skills/` viết cho Claude nhưng đọc được như hướng dẫn thường.

Lệnh phát triển ở trên chỉ chạy app học và Gateway. Với checkout mới, xem [Quick Start](../README.md#-3-hướng-dẫn-bắt-đầu-nhanh-quick-start) để build các gói phụ thuộc trước.

Số ca tham chiếu ở lần đo 05/12: Gateway 746 (745 đạt, 1 bỏ qua); host-shell 261 (Vitest) + 13 (node); `mfe-social` 166; e2e 238 đạt, 13 bỏ qua.

## 3. Luật phải giữ

- Bảy nguyên tắc kiến trúc và danh mục đóng 8 thuật toán (A1–A8) trong `AGENTS.md` mục 2–3. Tóm tắt: contract trước (`packages/contracts`), client không giữ khóa, gọi AI qua Gateway, đầu ra LLM phải qua Zod, không import chéo giữa các `mfe-*`.
- **Không sửa migration đã phát hành** trong `apps/gateway/drizzle/`. Đổi schema thì sinh migration mới: `corepack pnpm --filter @vietlearning/gateway db:generate --name <ten>`.
- `AGENTS.md`: turbo có thể tự sửa; không commit thay đổi đó.
- Hai luật trên đang được ép bằng hook của Claude Code (`.claude/hooks/`). **Codex không chạy các hook này, phải tự giữ.**
- Mỗi chữ trên giao diện có cả tiếng Việt và tiếng Anh; nội dung học giữ tiếng Việt.
- Chỉ chép mã giấy phép MIT, Apache-2.0, BSD, ISC (ghi nguồn).
- Mỗi việc ghi một dòng vào đầu bảng mục 0 của nhật ký. Nhật ký gộp kiểu `union`: sau khi gộp nhánh nhớ kiểm không nhân đôi (`grep -c "^## 1\." docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` phải ra 1).
- Chỉ gộp sau khi mọi bước của `kiem-truoc-khi-gop` đạt; không gộp nhánh của người/phiên khác khi người dùng chưa đồng ý rõ ràng. Không tự triển khai, không dùng dịch vụ tốn tiền khi chưa được đồng ý.
- Phân biệt rõ: đã viết mã / đã chạy thử / đã kiểm thử / đã triển khai / đã nghiệm thu.
- Máy dev dùng chung: không tắt tiến trình theo tên, chỉ tắt PID mình mở.

## 4. Đợt sắp xếp lại dự án (05/12)

Kế hoạch: `docs/superpowers/plans/2026-12-05-sap-xep-lai-du-an.md`.

| Đợt | Việc | Trạng thái |
|---|---|---|
| 1–6 | Sửa tài liệu; dọn `docs/`; ảnh bằng chứng; gom test trùng; chia `mfe-path`; chia `host-shell/src` | Đã gộp (PR #97–#102) |
| 7 | Tách `packages/contracts/src/db/schema.ts` | **Bỏ**: drizzle-kit 0.30.6 không nạp được tệp tách ra (PR #103 chỉ ghi nhật ký) |
| 8 | Tách `apps/gateway/src/services/chat/groups.ts` | Đã gộp (PR #104) |
| 9 | Rút khai báo thuần của `packages/state/src/sync.ts` sang `src/sync/` | Đã gộp (PR #106) |
| 10 | Rút khai báo thuần của `packages/api-client/src/session.ts` sang `src/session/` | Đã gộp (PR #107): rà kiến trúc đạt; trên máy ảo đạt giữ phiên, làm mới token, đăng ký, đăng nhập, đăng xuất, khôi phục bằng mã. Chưa thử tạo khách lần đầu trên máy ảo |

Viết lại tên trong mã thì lưu ý: có test đọc tệp theo đường dẫn (`apps/host-shell/src/shell/noModeBar.test.ts`), TypeScript không báo khi chuyển tệp.

## 5. Kế hoạch tính năng còn mở

| Việc | Tài liệu (`docs/superpowers/`) | Trạng thái |
|---|---|---|
| Dự án 4 (bạn bè) — **Task 19**: nối toàn bộ, pháp lý, e2e chat/gọi/nhóm, AVD, rà tổng | `plans/2026-11-25-ban-be.md` | Đã có E2E và kiểm hàng đợi trên WebView. Còn gọi nhóm, thoát đột ngột, hai Android thật, quyền riêng tư và rà tổng. [Báo cáo Task 19](nhat-ky/DA4-KIEM-TICH-HOP.md). Production vẫn mặc định tắt chat. |
| Dự án 3 — học từ đầu có hình ("Nhập môn") | `specs/` và `plans/2026-12-03-hoc-tu-dau-co-hinh*.md` | Đã triển khai và kiểm bài nháp `a và o` với tranh và giọng Bắc cục bộ. Chờ duyệt học liệu cho bản chấm. |
| Dự án 5 — quản trị soạn bài, đồng bộ về app | `specs/` và `plans/2026-12-03-quan-tri-soan-bai*.md` | Người dùng đã duyệt spec; chưa viết mã (đọc mã 05/12). Làm sau dự án 3 (dùng chung khuôn `contracts/course`) |
| Thiết kế dự án 2 (bài học kiểu game), 4 (bố cục máy tính), 1 (hồ sơ, nhân vật) | `docs/thiet-ke/GIAO-VIEC-CODEX-THIET-KE-GIAO-DIEN.md` | Đã có bản phác sáng bấm thử hành trình `a và o`, chờ duyệt trước khi viết spec cho luồng này. Các phần thiết kế còn lại theo kế hoạch. |
| Gateway trên Azure for Students + tên miền | `specs/2026-12-04-gateway-azure-design.md`, `plans/2026-12-04-gateway-azure.md` | Chưa làm (chưa có `deploy/`). Kế hoạch ghi: chỉ lên mạng sau khi xong Dự án 4 Task 15–19 |
| Triển khai (Neon, Cloudflare Pages, APK ký) | `plans/2026-12-02-trien-khai-do-an.md` | Chưa triển khai. Phần Render đã được kế hoạch Azure thay |
| iOS | `plans/2026-12-02-mo-rong-ios.md` | Chỉ có kế hoạch |

Ô `- [ ]` trong các kế hoạch cũ không được đánh dấu đều; xem nhật ký và `git log` để biết việc nào đã làm.

Thứ tự người dùng chốt cho nhóm việc học liệu: dự án 3 → 5 → 2 → 4 → 1.

### 5.1. Giao việc cho Codex (cập nhật 07/12)

| Model | Vai trò | Bàn giao đầu ra |
|---|---|---|
| Astra 6.2 | Low cho đầu ra cần chỉn chu theo đề bài rõ. Medium cho lập kế hoạch, kiến trúc và phân tích lỗi khó. | Ghi phương án, phụ thuộc và cách nghiệm thu. Đưa quyết định lớn cho người dùng duyệt. Sau khi chốt, giao Sol 6.2 Medium thực thi nếu cần tách vai. |
| Sol 6.2 | Low cho sửa mã nhỏ đã rõ. Medium cho triển khai, sửa lỗi và kiểm thử. | Sửa trong phạm vi được giao, chạy kiểm thử và ghi kết quả. Chuyển bằng chứng về Astra nếu phát hiện lỗi khó hoặc giả định kiến trúc sai. |
| Luna | Low cho việc nhỏ lặp lại. Medium khi phải đối chiếu vài điều kiện. Chỉ cân nhắc High nếu Medium bỏ sót và kết quả vẫn dễ kiểm. | Phân loại yêu cầu, tra tài liệu, chuyển việc và tổng hợp trạng thái. |
| Terra | Low cho ảnh chụp hoặc một bước giao diện đơn giản. Medium cho nhiều màn hình, so bố cục hoặc chỉnh nhỏ dễ kiểm. | Lưu bằng chứng giao diện và chỉ ra màn hoặc trạng thái cần đối chiếu. |

Chọn mức thấp nhất đủ làm việc. Sol và Astra tối đa Medium, kể cả tác vụ con. Phiên điều phối giữ mục tiêu chung, nhận kết quả và đối chiếu tiêu chí nghiệm thu. Dùng một model nếu model đó làm tốt toàn bộ việc.

### 5.2. Phạm vi bổ sung ngày 06/12

**Mốc bản đem chấm (06/12, chọn đầy đủ cả ba phương án):** nghiệm thu Bạn bè theo Task 19, landing đạt E2E, quản trị đạt E2E, hoàn thành một hành trình học giao diện sáng và chạy trọn một bài Nhập môn có hình. Cả năm kết quả cần bằng chứng trên cùng phiên bản.

Xem [bảng tiến độ theo từng việc](superpowers/plans/2026-12-06-tiep-noi-ban-giao-codex.md#bảng-tiến-độ-và-đối-chiếu-bàn-giao) để biết việc nào đã có bằng chứng, ai phụ trách và cần gì để đóng. Xem [mục 0 nhật ký dự án](NHAT_KY_CHUYEN_DOI_MOBILE.md#0-nhật-ký-theo-việc-mới-nhất-ở-trên) để tra lịch sử chỉnh sửa theo ngày.

Các dòng dưới đây ghi yêu cầu và căn cứ ban đầu. Xem [kế hoạch thực hiện theo đợt](superpowers/plans/2026-12-06-tiep-noi-ban-giao-codex.md) để giao việc cho Sol, tra phụ thuộc và các mốc cần người dùng chốt. Người dùng đã duyệt toàn bộ kế hoạch ngày 06/12 và chọn chính bài Nhập môn có hình cho hành trình học sáng. Đợt 0 đã bắt đầu.

| Nhánh việc | Căn cứ và bước tiếp theo | Kết quả cần xem trước khi chuyển bước |
|---|---|---|
| Thiết kế sáng | Dùng bản sáng trong `CuTit-Sang-Toi-Dong-Bo.html` để đối chiếu [đề bài giao diện](thiet-ke/GIAO-VIEC-CODEX-THIET-KE-GIAO-DIEN.md). CSV liệt kê 12 màn tương tác mẫu và 19 khung minh họa của app. FIG là bộ khung phiên bản trước. Bốn tệp do người dùng cung cấp ở thư mục `Downloads/CuTit-Bo-Thiet-Ke` trên máy bàn giao. | Lập danh sách màn dùng được, màn còn thiếu trạng thái và màn cần phác lại. Người dùng duyệt phác thảo trước khi viết spec. App học chỉ dùng giao diện sáng ở giai đoạn này. Thiết kế tối để cuối cùng. |
| Bạn bè trong phần game hóa | Khi bàn dự án 2, đối chiếu luồng học với [Task 19 của Bạn bè](superpowers/plans/2026-11-25-ban-be.md) và các lỗi ở mục 6. Ví dụ để thảo luận là mời một người bạn luyện cùng sau khi học xong. | Chốt điểm vào, người nhận thấy gì, và hành trình học tiếp tục thế nào nếu bạn không tham gia. Kiểm tra phụ thuộc vào kết bạn, quyền riêng tư và nhắn tin trước khi đưa vào spec. |
| E2E landing | [Suite landing](../apps/landing/e2e/landing.spec.ts) khai báo 29 ca, đã có lệnh chạy trong [CI](../.github/workflows/ci.yml). Đề xuất đi hết hành trình từ nút mở app tới màn đích, rồi từ nút tải APK tới kiểm nội dung bằng SHA-256 với bản thử biết trước. | Có bằng chứng trình duyệt mở đúng màn và tệp tải xuống khớp mã công bố. |
| E2E quản trị | [Suite admin](../apps/admin/e2e/admin.spec.ts) có hai ca dùng Gateway và PGlite. CI chưa gọi suite này. Đề xuất chạy lại suite hiện có, đưa vào CI rồi bổ sung luồng xử lý báo cáo chat cho từng vai trò. | CI chạy suite trên thay đổi liên quan. Kiểm được kết quả thao tác của người có quyền và trường hợp tài khoản bị giới hạn. |

Hiện trạng E2E trên được xác định bằng đọc mã và cấu hình. Lượt lập kế hoạch chưa chạy lại test. Các phụ thuộc của Nhập môn, quản trị soạn bài và triển khai vẫn được theo dõi trong bảng mục 5; các lỗi thiết bị và phần chưa kiểm có bằng chứng ở mục 6.

## 6. Việc còn tồn và điều chưa kiểm

Lấy từ nhật ký ngày 02–05/12. Mục có ghi "(đọc mã 05/12)" đã đối chiếu bằng cách đọc mã, chưa tái hiện; **các mục còn lại chưa kiểm lại**.

**Lỗi tìm được khi thử điện thoại thật (05–06/12, PR #110) — chưa sửa**

Chi tiết, log và cách dựng lại môi trường thử: `docs/nhat-ky/THU-DIEN-THOAI-THAT.md` (số trong cột đầu khớp tệp đó). "Chưa rõ" nghĩa là chưa điều tra: tìm nguyên nhân trước khi sửa.

| # | Lỗi | Đã biết gì | Chỗ bắt đầu xem |
|---|---|---|---|
| 8 | Kẹt "Bạn đang trong một cuộc gọi khác", đóng mở app cả hai máy vẫn bị | `POST /v1/calls` trả 409; nguyên nhân chưa rõ; cuộc đã có người vào chỉ tự dọn sau 6 giờ | `apps/gateway/src/services/calls/calls.ts` (`activeCallOf`, `sweep`, `leaveAll`) |
| 9 | Không gửi được ảnh trong chat | Không có yêu cầu tải ảnh tới Gateway; logcat có NPE lúc nhận ảnh đã chọn; chưa rõ | `apps/mfe-social/src/chat/Composer.tsx`, `src/media/prepareImage.ts` |
| 3 | Gọi video với Cu Tít không dùng được ("chưa nhận, thử lại") | Không có yêu cầu `transcribe` nào; chưa rõ | `apps/mfe-conversation/src/call/` |
| 2 | Gọi thoại với Cu Tít không ổn định | `gateway.env` không có nhà cung cấp TTS nên `/v1/speech/synthesize` trả 503; chưa kiểm có liên quan không | như trên |
| 5 | Không có đường mở chat/gọi 1-1 với bạn mới kết | `createDm` chỉ được gọi từ màn chọn bạn của nhóm | `apps/mfe-social/src/groups/FriendPicker.tsx` (liên quan Task 19) |
| 6 | Đặt tên bạn bè ở Tin nhắn báo lỗi chung khi chưa có tên hiển thị | Gateway trả 409 `display_name_required`, giao diện không xử lý | `apps/mfe-social/src/privacy/HandleSetup.tsx` |
| 7 | Cuộc gọi đến không có chuông | Không thấy mã phát âm chuông khi app đang mở | `apps/mfe-social/src/call/IncomingCall.tsx` |
| 10 | Mất nhạc nền khi thử gọi | Người dùng báo; chưa rõ lúc nào mất | |
| 4 | Không đổi được camera trước/sau | Chưa có nút đổi | `VideoCallView.tsx`, `mfe-vision/src/camera/CameraScreen.tsx`, màn gọi bạn bè |
| 11 | Màn gọi đến và màn đang gọi giống Google Meet, không giống cuộc gọi thường | Phản hồi thiết kế: cần bản phác cho người dùng duyệt trước | `apps/mfe-social/src/call/` |
| 1 | Nói xong phải bấm micro lần nữa mới ghi nhận | Phản hồi trải nghiệm | |
| 12 | Ảnh chỉ có bàn phím nhưng nhận ra cả "bàn phím" và "laptop" | Độ chính xác của AI nhận ảnh | |

**Lỗi/hạn chế đã biết**
- Gọi nhóm: một người bấm Từ chối thì cuộc gọi vẫn tiếp tục cho người khác (đọc mã 05/12); theo nhật ký, máy khác của chính người đó vẫn đổ chuông.
- Máy khóa PIN: Từ chối/Trả lời trên thông báo chỉ chạy sau khi mở khóa.
- APK cũ không hiện thông báo cuộc gọi với Gateway mới.
- Phát hiện refresh token bị dùng lại: Gateway thu hồi cả họ phiên và ghi audit nhưng không đóng WebSocket đang mở (đọc mã 05/12: `apps/gateway/src/routes/auth.ts`).
- Đăng nhập (theo lượt rà PR #111, chưa tái hiện): đăng nhập bằng mật khẩu cũ chen đúng lúc đổi mật khẩu có thể để sót phiên mới (cửa sổ rất hẹp); hai lần làm mới cùng một token thì lần thua bị coi là dùng lại và người dùng bị đăng xuất.
- Test đua `apps/gateway/test/auth-concurrency.test.mjs` chỉ chạy khi có `TEST_DATABASE_URL` (Postgres thật). Từ 13/12 CI chạy nó ở job `gateway-postgres` (CI-POSTGRES). Từ 13/12 (TEST-POSTGRES-24) đã có ca đi qua ba route đổi/đặt lại mật khẩu (`/v1/me/password`, `/v1/auth/password/reset-backup`, `/v1/auth/password/reset-email`).
- Chạy cả bộ test Gateway với `TEST_DATABASE_URL`: các ca đỏ vì dùng chung một database rồi đếm toàn bảng (`chat-attachments`, `feedback`, `feedback-purge`, `calls-idle`) đã sửa ngày 13/12 (TEST-POSTGRES-24): test mới cần DB trống thì dùng `testDbProvider()` trong `apps/gateway/test/helpers.mjs` (Postgres: mỗi lần gọi một database mới). Lỗi cách viết test, không phải lỗi mã. Từ 13/12 CI chạy cả bộ này trên Postgres 16 thật ở job `gateway-postgres`, job này chặn merge qua `verify`.
- Theo lượt rà PR #96 (chưa tái hiện): tin hủy FCM có thể tới trước tin mời; bản app cũ còn hiện dải báo khi đang mở.
- CI: job `performance` từng chập chờn đỏ ở trang `/` (CLS 0,221); đã sửa ở PR #109, theo dõi xem còn tái diễn không.
- Test chờ phần tải lười có thể chập chờn khi máy rất tải (đã sửa các ca gặp ở `mfe-learner`, `mfe-social`).

**Chưa kiểm**
- Điện thoại Android thật: đã thử một phần (05–06/12, xem trên). Còn Doze, thông báo đẩy khi app đóng, loa/tai nghe/Bluetooth, nghe hai chiều trong cuộc gọi giữa hai máy.
- Neon (Postgres trên mạng): chưa thử. Postgres 16 chạy bằng Docker trên máy đã thử (PR #111, sửa lỗi đăng xuất/đổi mật khẩu còn sót phiên).
- Gọi video giữa hai thiết bị **thật** (mới thử điện thoại với máy ảo, có thấy hình); TURN `hf` gọi thật.
- Skill thử máy ảo cần cập nhật: bước "Create account" nay mở form đăng ký.
- Quick Start trên máy sạch.
- Điểm A2 và đường cao độ mẫu 6 thanh chưa đối chiếu bản ghi người bản ngữ.
- iOS/Safari.

**Tài liệu còn để trống**
- Chính sách quyền riêng tư còn ghi bản nháp và `[Cần điền]` phần liên hệ (`apps/host-shell/src/screens/ho-so/privacyI18n.ts`, khóa `contact1`).
- `[CẦN ĐIỀN]` trong `docs/van-hanh/SU-CO-LO-DU-LIEU.md`, `BACKUP.md`, `docs/phap-ly/DATA-SAFETY.md`.

**Thư mục phụ cũ** (`.claude/worktrees/`): bảng rà ở `docs/RA-WORKTREE-CU.md` (ảnh chụp 05/12), chưa xóa gì. Công cụ chấm model `eval:llm` chỉ có ở nhánh `claude/bo-thu-model-ai-5dcf1f` trên máy (theo bảng rà: chưa đẩy lên GitHub, không có trong `main`); đừng xóa nhánh đó.

## 7. PR đóng mà không gộp

Mã/tài liệu trong các PR này **không có trên `main`**; đừng coi là đã làm.

| PR | Nội dung |
|---|---|
| #34 | Tách mã thành 4 thư mục sở hữu cho 4 thành viên |
| #35 | Slide giới thiệu app cho nhóm |
| #36 | Gói cài đặt cho thành viên mới |
| #37 | `backlog.xlsx` và Issues nháp cho nhóm |
| #38 | Nhật ký bàn giao 24/11 |

## 8. Việc chỉ người dùng làm được

- **Đổi các khóa đã lộ và thu hồi khóa cũ:** Groq, OpenRouter, mật khẩu ứng dụng Gmail, token Hugging Face, tài khoản/credential Metered. Cách làm: Task 7 của `docs/superpowers/plans/2026-12-02-trien-khai-do-an.md`. Nhật ký chưa có dòng nào ghi là đã đổi. AI không được xem hay dán giá trị khóa.
- Điền thông tin liên hệ và các chỗ `[CẦN ĐIỀN]`.
- Thử tiếp trên điện thoại thật những mục còn lại ở mục 6; đưa bản ghi giọng người bản ngữ.
- Tạo tài khoản dịch vụ, tên miền, bấm trên trang nhà cung cấp khi triển khai.
- Giữ keystore ký APK (ngoài repo; xem `docs/van-hanh/KY-APK.md`).
- Đã đồng ý (13/12): nút Tạo âm thanh (Gemini) và nhập bằng AI **bật mặc định** trên máy chủ khi có `GEMINI_API_KEY`; tắt bằng `CONTENT_TTS_PROVIDER=none` / `CONTENT_AI_IMPORT_ENABLED=false`. Còn cần: thêm secret `GEMINI_API_KEY` vào repo (để thử thật trên CI, nhãn PR `thu-that`; người dùng chọn để sau, 14/12) và đặt khóa trong môi trường máy chủ. Chi tiết ở `docs/cuoi-du-an-checklist.md` mục Task 14 (làm lại) và Task 15.
- Quyết định gỡ hẳn API trạm dựng âm thanh, bảng `tts_stations` và `tools/tts-worker` (giao diện đã gỡ 13/12) hay giữ để dùng sau.
