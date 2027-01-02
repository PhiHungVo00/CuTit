# 🤖 Hướng Dẫn Kỹ Thuật Dành Cho AI Agents & Lập Trình Viên (AGENTS.md)
> **Dự án:** Học Tiếng Việt Cùng Bé Cu Tít (Agentic Vietnamese Learning)  
> **Khóa học:** Chuyên đề Mobile & Pervasive Computing (SE405.R11 - UIT)  
> **Tài liệu tham chiếu chuẩn:** `docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx`

---

## 📌 0. Đọc trước khi sửa giao diện hoặc giao việc viết code

**Bắt buộc đọc [`docs/thiet-ke/QUY-TAC-CHU-DU-AN.md`](docs/thiet-ke/QUY-TAC-CHU-DU-AN.md)**: bộ Cu Tít mới, chỉ theme sáng, desktop 3 cột, màn gọi kiểu iMessage, trần CSS, ai viết code và giao bằng công cụ nào. **Mọi việc giao diện đọc thêm [`docs/thiet-ke/QUY-TAC-MOBILE.md`](docs/thiet-ke/QUY-TAC-MOBILE.md)** (bố cục màn điện thoại, có ví dụ đúng/sai).

---

## 🏛️ 1. Cấu Trúc Monorepo & Quy Ước Sở Hữu

Hệ thống được tổ chức theo **Turborepo + PNPM Workspaces**. Mỗi thành viên sở hữu các module độc lập:

- `apps/host-shell` (M3 - FE Lead): Khung app **ghép MFE lúc build** (route lazy, không Module Federation runtime), thanh tab, PWA, Capacitor 7 (Android), cấu hình Gateway + phiên tài khoản khách + khởi động đồng bộ (`src/account/`).
- `apps/gateway` (M1 - BE Lead, M2): Backend Fastify, Adapter STT/TTS/LLM/Vision (Gemini), Rate Limit & Quota theo user, **DB qua Drizzle** (`DATABASE_URL` → Postgres; không có → PGlite), migration đánh số trong `apps/gateway/drizzle/`, tài khoản khách + JWT (`/v1/auth/*`), `/v1/sync`, `DELETE /v1/me`.
- `apps/admin`: Trang quản trị web cho chủ app (đăng nhập mật khẩu + TOTP, hàng chờ góp ý, báo cáo chat, nhật ký). Chạy localhost, không nằm trong app học.
- `apps/landing`: Trang giới thiệu tĩnh vi/en (Vite, không React) + trang tải APK.
- `apps/mfe-conversation` (M3 FE, M1 BE): Màn hình M1 (Chat Canvas), M7 (Roleplay Simulator).
- `apps/mfe-path`: Lộ trình học (bản đồ unit, phiên bài học, ôn tập, kiểm tra vượt unit, mục tiêu và nhắc học).
- `apps/mfe-practice` (M4 FE, M2 BE): Màn hình M5 (Adaptive Drills), M8 (Sentence Builder).
- `apps/mfe-learner` (M4 FE, M2 BE): Màn hình M9 (Analytics), M11 (Onboarding), M12 (Preferences).
- `apps/mfe-speech-lab` (M5): Màn hình M2 (Pitch Visualizer), M6 (Dialect Switcher).
- `apps/mfe-vision` (M5 FE, M1 BE): Màn hình M4 (AR Camera Surface).
- `apps/mfe-knowledge` (M2): Màn hình M3 (Honorific Matrix), M10 (Culture Guide).
- `apps/mfe-social`: Bạn bè (tìm bạn, lời mời, chat, nhóm, gọi thoại/video, chặn/báo cáo, cổng tuổi).
- `packages/contracts`: Hợp đồng Zod Schema & Drizzle ORM Schema dùng chung.
- `packages/audio-dsp`: Xử lý âm thanh F0 YIN, DTW (Thuật toán A1, A2).
- `packages/content`: Kho dữ liệu JSON (Xưng hô, Phương ngữ, Văn hóa, Kịch bản).
- `packages/exercises`: Các dạng bài tập thuần dùng chung cho MFE và lộ trình (nhận item, trả `ExerciseResult`).
- `packages/prompts`: Thư viện Prompt có phiên bản cho Bé Cu Tít (PromptBuilder).
- `packages/shared`: EventBus (Singleton + Observer), Thuật toán SM-2 (A4).
- `packages/ui`: Design System, Design Tokens, Thành phần giao diện dùng chung (M3).
- `packages/api-client`: Client Gateway có kiểu (Zod theo contract, lỗi chuẩn hóa, SSE, gửi lại một lần khi 401); subpath `./session` = phiên tài khoản khách (tạo lười, refresh xoay vòng, mã khôi phục) — import lười.
- `packages/native`: Cầu nối năng lực thiết bị (TTS native/Web Speech, mở Cài đặt app).
- `packages/state`: Kho người học Zustand + lưu bền (hồ sơ, tùy chỉnh, thẻ SM-2, lượt làm bài, thời gian học, đồng ý), i18n `defineMessages`; subpath `./sync` = hàng đợi đồng bộ local-first (KHÔNG re-export từ `index.ts`).

### Lệch TDD có chủ đích (đã ghi trong nhật ký)
- **Ghép MFE lúc build thay cho Module Federation runtime** (offline, đóng gói store, không trùng React). Nguyên tắc 7 được ép bằng `pnpm lint:boundaries` (dependency-cruiser).
- **Capacitor 7** thay vì 6 (targetSdk 35 của Google Play).
- **i18n tự viết** (`defineMessages` trong `packages/state`) thay i18next — ngân sách bundle đầu.
- **Đăng nhập:** tài khoản khách + mã khôi phục, thêm tên đăng nhập/mật khẩu và Google (`routes/authPassword.ts`, `routes/identities.ts`); dev/test dùng **PGlite** thay Postgres; `AUTH_REQUIRED` bật ở mọi môi trường (chỉ test cô lập đặt `false`).
- Nhật ký: mỗi việc một tệp `docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md` (xem mục 7 và `docs/nhat-ky/viec/README.md`); tệp cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` chỉ còn để tra cứu, theo giai đoạn: `docs/nhat-ky/`; kế hoạch tổng: `docs/KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`.

---

## ⚖️ 2. Bảy Nguyên Tắc Kiến Trúc Bắt Buộc (Mục 3 TDD)

Mọi dòng mã do AI Agent hoặc thành viên viết bắt buộc phải tuân thủ:

1. **API-first:** Mọi năng lực có nhà cung cấp (STT, TTS, LLM, Vision) đều gọi qua Gateway. Không tự train hoặc tự host AI trong MVP.
2. **Client mỏng - Zero Secret Key:** Trình duyệt và ứng dụng client tuyệt đối không giữ API Key. Mọi Secret Key nằm ở biến môi trường server.
3. **Tự viết có kiểm soát:** Chỉ tự viết khi không có API thương mại, và chỉ nằm trong danh mục đóng 8 thuật toán (A1 đến A8).
4. **Hướng năng lực trừu tượng:** Code gọi `stt.transcribe`, `tts.synthesize`, không gọi trực tiếp tên hãng. Đổi nhà cung cấp qua cấu hình môi trường.
5. **Contract-first:** Sửa đổi API phải cập nhật `packages/contracts` trước. Frontend làm việc với Mock Server từ ngày đầu.
6. **Đầu ra LLM luôn có cấu trúc JSON:** Bắt buộc có Zod Schema xác thực ở Gateway. UI không render HTML thô từ LLM.
7. **Độc lập triển khai:** Mỗi Remote MFE build độc lập, không import chéo remote khác. Giao tiếp qua URL, Event Bus hoặc State Slice do Host cấp.

### Quy tắc chủ dự án: app có gì, trang quản trị quản lý được cái đó (25/12/2026)

- Mọi tính năng app đang có phải quản lý được ở `apps/admin`. Làm tính năng mới thì làm luôn phần quản trị trong cùng việc (contract → route `apps/gateway/src/routes/admin/` → màn admin → test). PR chưa có phần quản trị thì ghi rõ lý do hoặc issue theo dõi.
- "Quản lý" nghĩa là bật/tắt, giới hạn, nội dung do chủ app soạn, số liệu tổng hợp và xử lý báo cáo. **Không** mở rộng quyền xem dữ liệu riêng của người học; giữ phân quyền theo vai trò và ghi nhật ký quản trị cho mọi thao tác.

---

## 📋 3. Danh Mục Đóng 8 Thuật Toán Tự Viết (Mục 8 TDD)

Tuyệt đối không tự ý bổ sung thuật toán ngoài danh mục sau nếu chưa có sự phê duyệt của Lead Dev:

- **A1:** Trích xuất cao độ F0 YIN/McLeod & Semitone (`packages/audio-dsp/src/pitch/yin.ts`).
- **A2:** So sánh contour DTW & Pearson 6 thanh điệu (`packages/audio-dsp/src/pitch/dtw.ts`).
- **A3:** Chấm phát âm tổng hợp so khớp từ NFC kết hợp A2 (`apps/gateway/src/services/assessment/`).
- **A4:** Lặp lại ngắt quãng SuperMemo-2 (`packages/shared/src/srs/sm2.ts`).
- **A5:** Kiểm tra xếp lớp thích ứng Staircase/Elo (`apps/gateway`).
- **A6:** Bộ luật đại từ xưng hô tiếng Việt 20 cặp (`packages/content/src/honorifics/`).
- **A7:** Ánh xạ từ vựng phương ngữ 3 miền (`packages/content/src/dialects/`).
- **A8:** Kiểm tra trật tự câu ghép đốt tre (`packages/contracts` & `apps/gateway`).

---

## 🛠️ 4. Quy Lệnh Chuẩn & Kiểm Thử

```bash
# Cài đặt thư viện
pnpm install

# Kiểm tra kiểu dữ liệu toàn monorepo
pnpm build

# Chạy môi trường phát triển
pnpm dev

# Chạy kiểm thử tự động
pnpm test

# Kiểm tra ranh giới MFE (Nguyên tắc 7)
pnpm lint:boundaries

# Sinh migration sau khi sửa packages/contracts/src/db/schema.ts (không sửa migration đã phát hành)
pnpm --filter @vietlearning/gateway db:generate --name <ten>

# e2e (Gateway thật PGlite tự chạy kèm; bản build phải trỏ đúng cổng gateway)
VITE_GATEWAY_URL=http://localhost:4000 pnpm --filter @vietlearning/host-shell build
pnpm --filter @vietlearning/host-shell e2e
```

---

## 🧭 5. Phân việc theo model

- **Ai viết code:** Claude điều phối và rà; giao diện giao agy CLI (Gemini Helium high), logic giao OpenCode (DeepSeek 1214 low) và agy CLI (Sonnet 5.5 medium). Lệnh và chi tiết: `docs/thiet-ke/QUY-TAC-CHU-DU-AN.md` (người dùng chốt 25/12/2026). Ngoại lệ **tới hết 31/12/2026**: Claude được viết code không đổi giao diện. Từ 29/12/2026 Claude tiếp quản phát triển tới khi xong các phần dang dở (xem ghi chú trong tệp đó).
- **Sonnet** điều phối, rà thường ngày (kể cả `kien-truc` rà PR đụng DB, auth, native). **Haiku** tìm/đọc, tóm tắt, việc máy móc. **Opus chỉ dùng cho bug kiến trúc khó** (người dùng chốt 25/12/2026), và một lượt `kien-truc` rà tổng trước khi phát hành (đăng nhập, dữ liệu người dùng, DB/migration, native Android, pháp lý).
- **Agent** (model và effort ghi trong `.claude/agents/`): `kien-truc` (kiến trúc, bảo mật, DB, auth, lỗi khó, rà cuối), `lam-tinh-nang` (tính năng nhiều tệp), `sua-nho` (lỗi đã rõ, CI đỏ), `tai-lieu` (đọc code, tài liệu, ảnh). Agent viết code chỉ dùng khi Claude đang được phép viết.
- Model rẻ làm 2 lần vẫn hỏng ⇒ chuyển lên model cao hơn. Việc đụng DB, auth, native Android hay pháp lý ⇒ `kien-truc` xem lại.
- **Không gì vào `main`** nếu chưa qua skill `kiem-truoc-khi-gop` (rà bằng `/code-review`, `/security-review`, plugin và trợ năng ghi trong skill đó).
- **Xanh mới gộp, đỏ thì tự sửa** (chủ dự án chốt 30/12/2026): `main` đã khóa, chỉ nhận PR có kiểm tra `verify` xanh (không đẩy thẳng). Phiên mở PR phải theo dõi CI của PR đó (bật Auto-fix trong app, hoặc đăng ký sự kiện PR) và tự sửa tới khi xanh; PR do Codex/agy mở thì phiên giao việc theo dõi. `main` đỏ sau khi gộp thì phiên vừa gộp sửa ngay.
- **Hỏi trước** khi dùng dịch vụ có phí hoặc cần đăng nhập mới, `/code-review ultra`, hay sửa `.claude/settings.json`.
- **Hook** (`.claude/settings.json`): chặn sửa migration đã phát hành; chặn commit `AGENTS.md` bị turbo tự sửa.

**Cách làm việc với người dùng:**
- Có ý hay hơn đề xuất của người dùng thì phải nói ra kèm lý do trước khi làm.
- Cần plugin, hook, skill, MCP, subagent hay phiên mới thì hỏi người dùng, đừng cố làm thiếu công cụ.
- **Giao việc bằng phiên con, không bằng subagent chạy ngầm** (người dùng chốt 20/11/2026). Phiên chính mở phiên con từ chính nó (hiện thành các dòng lồng dưới phiên chính, người dùng mở xem và nhắn chỉnh được), chọn model theo bảng trên. Việc nào độc lập thì mở nhiều phiên con chạy đồng thời. Subagent chỉ dùng cho việc rất nhỏ cần kết quả ngay trong lượt.
- **Làm gì cũng ghi nhật ký** (mỗi việc một tệp `docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md`: làm gì, tệp nào, đã kiểm thế nào / chưa kiểm gì), kể cả việc chỉ đọc, bàn thiết kế, tạo tài nguyên. Không thêm dòng vào tệp nhật ký cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` (chỉ còn để tra cứu). Mỗi phiên con tự ghi tệp của mình.

### Việc GitHub Actions làm được thì để Actions làm (chủ dự án chốt 02/01/2027)

Repo công khai nên máy Actions tiêu chuẩn không tính phí; lượt model thì có hạn. Không tự làm tay việc đã có workflow:

| Việc | Dùng |
|---|---|
| Build, test, ranh giới, dung lượng, e2e | CI của PR (`ci.yml`), không chạy cả bộ trên máy |
| Phát hành web, trang giới thiệu, quản trị, APK | tự chạy sau CI xanh của `main` (`phat-hanh.yml`) |
| Dựng ứng viên và tự đăng APK React Native | nâng `version` trong `apps/mobile/rn-version.json` rồi gộp (`chuan-bi-phat-hanh-rn.yml` dựng đủ 3 cổng, ký và tự gọi `phat-hanh-rn.yml` nếu `vars.PHAT_HANH_BAT == 'true'`, ghi rõ chưa thử máy thật) |
| Phát hành tay APK React Native và kiểm sau phát hành | bấm tay `phat-hanh-rn.yml` trên `main` (vẫn bắt buộc `da_thu_cai_de_may_that=true`, dùng khi tắt tự đăng hoặc muốn xác nhận tay); tự kiểm sau `Phát hành` bằng `kiem-phat-hanh-rn.yml` |
| Kiểm máy chủ thử sau khi cập nhật hoặc phát kho bài | `kiem-may-chu-thu.yml` |
| Cập nhật máy chủ thử | tự chạy sau CI xanh của `main` khi mã máy chủ đổi (`cap-nhat-may-chu-thu.yml`, vẫn bấm tay được), không làm tay; migration hỏng thì không tự lùi |
| Phát kho bài đóng sẵn lên máy chủ thử | tự chạy sau khi máy chủ thử cập nhật (`phat-kho-bai.yml`: `thu`, chỉ `ghi` khi có thay đổi); vẫn bấm tay được (`thu` rồi `ghi <base_version> <plan_hash>`) |
| Đóng gói Gateway | `dong-goi-gateway.yml` |
| Chụp màn hình web | `chup-man-hinh.yml` |
| So màn React Native với web, thử giả lập, iOS | `so-man-hinh-rn.yml`, `thu-emulator.yml`, `mobile-rn-*.yml` |
| Dựng giọng đọc | `dung-giong.yml` |
| Theo dõi máy chủ sập, tổng hợp hằng ngày | `canh-sap.yml`, `tong-hop.yml` |
| CI của PR đỏ vì chập chờn | `chay-lai-job-do.yml` tự chạy lại một lần; đỏ lần hai mới xem log |

- Chờ CI thì **kết thúc lượt** và đợi sự kiện PR, không `sleep`, không hỏi lại liên tục.
- Khi repo đã bật "Allow auto-merge": mở PR xong và đủ điều kiện gộp thì bật tự gộp (`gh pr merge --auto --merge`, phiên cloud dùng `gh api -X PUT repos/<owner>/<repo>/pulls/<số>/ccr/auto_merge -f merge_method=merge`), không ngồi chờ CI để gộp tay.

---

## 🧱 6. Quy trình 10 giai đoạn (người dùng đưa vào 21/11/2026)

Bản đầy đủ và mẫu báo cáo cuối giai đoạn: `docs/QUY-TRINH-VIBE-CODING.md`. Người dùng không phải lập trình viên chuyên nghiệp ⇒ giải thích tiếng Việt dễ hiểu. **Không viết code khi chưa hiểu yêu cầu, chưa có kế hoạch, chưa được xác nhận.** Ở dự án này: spec ở `docs/superpowers/specs/`, kế hoạch ở `docs/superpowers/plans/`, làm bằng các skill `superpowers:*`, thiết kế màn theo `docs/thiet-ke/NGUYEN-TAC-UI-UX.md`, bí mật ở `~/.becutit/gateway.env` (không vào repo). Đã có máy chủ thử; production chưa triển khai.

**Bắt buộc:** không làm vượt bước; xin xác nhận trước khi đổi kiến trúc quan trọng, xóa/ghi đè dữ liệu, đổi DB có rủi ro, dùng dịch vụ có phí, triển khai production; đọc hiểu + tìm nguyên nhân trước khi sửa; **phân biệt rõ** đã viết code / đã chạy thử / đã kiểm thử / đã triển khai / đã nghiệm thu; ưu tiên giải pháp đơn giản.

**Tham khảo code có sẵn trước khi viết tính năng mới** (người dùng chốt 22/11/2026): tìm trên web/GitHub xem đã có ai làm tính năng tương tự với cùng tech stack (React 18 + Vite, Capacitor 7, Fastify, Drizzle/Postgres, Zod) để tham khảo cho nhanh. Kèm điều kiện:
- **Giấy phép:** chỉ chép/chỉnh code MIT, Apache-2.0, BSD, ISC (ghi nguồn + giấy phép vào comment đầu tệp và `docs/`); **không** chép code GPL/AGPL/không có giấy phép (app phát hành thương mại, mã đóng).
- **Ưu tiên thư viện được bảo trì** (cài qua pnpm, kiểm số tải, lần cập nhật, lỗ hổng) hơn chép đoạn code rời; mọi thư viện mới vẫn qua ngân sách gói đầu (size-limit).
- **Hiểu rồi mới dùng:** đọc kỹ, viết lại theo kiến trúc dự án (7 nguyên tắc, contract trước, không import chéo MFE), có test của mình; không dán nguyên khối chưa kiểm.
- **Không lộ dữ liệu dự án** khi tìm kiếm (không dán code/khóa/thông tin người dùng lên dịch vụ ngoài). Ghi link nguồn đã tham khảo vào nhật ký.

**Báo cáo cuối mỗi giai đoạn** theo mẫu: Giai đoạn · Mục tiêu · Đã thực hiện · Kết quả kiểm tra · Vấn đề còn tồn tại · Điều kiện chuyển bước · Bước tiếp theo · Trạng thái (CHƯA BẮT ĐẦU / ĐANG THỰC HIỆN / CHỜ XÁC NHẬN / ĐÃ HOÀN THÀNH).

---

## 🙋 7. Quy trình nhận việc (chống làm trùng)

Các phiên agent dùng chung một tài khoản GitHub, nên "gán issue cho mình" không phân biệt được ai; luôn ghi **tên người hoặc tên phiên agent** trong issue và nhật ký.

**BẮT BUỘC khi được giao sửa bug hoặc làm việc mới:**

1. **Trước khi sửa:** chạy `node tools/ai-dang-giu/main.mjs <tệp hoặc từ khóa>` (công cụ chỉ đọc): dò issue đang mở, PR đang mở kể cả tệp PR đụng, nhánh remote mới đẩy (7 ngày, chưa vào `origin/main`), worktree trên máy có thay đổi chưa commit. Mã thoát: 0 = kiểm đủ, chưa ai giữ; 1 = có người giữ; 2 = thiếu tham số hoặc có nguồn KHÔNG kiểm được.
2. **Có người giữ** (mã 1): **KHÔNG sửa**; báo lại ai đang giữ, nhánh/issue nào; hỏi chủ dự án chờ hay làm phần khác. Mã 2 (có nguồn KHÔNG kiểm được mà chưa thấy ai giữ) chưa phải là trống — kiểm lại cho đủ rồi mới sang bước 3.
3. **Chưa ai giữ** (mã 0): **mở issue nhận việc TRƯỚC khi sửa** theo mẫu `.github/ISSUE_TEMPLATE/nhan-viec.md` (form chỉ hiện trên web; agent tạo bằng lệnh thì tự điền đủ các mục, mục "Nhánh" phải ghi đúng tên nhánh thật, nếu không lệnh dò không nhận ra issue của bạn), rồi đọc lại danh sách issue. Thấy hai issue trùng việc thì **issue số NHỎ hơn được giữ**, người kia dừng.

Mẫu lệnh mở issue nhận việc:

```bash
gh issue create --title "Sửa lỗi ..." --body "$(cat <<'EOF'
## Người hoặc tên phiên agent
Phiên OpenCode DeepSeek - sửa ...
## Nhánh
sua-loi-...
## Thư mục/tệp sẽ sửa
apps/host-shell/src/...
## Việc cần làm / xong là khi nào
... Xong khi build/test xanh và PR được gộp.
## PR nháp
(chưa có, sẽ điền số PR sau khi mở)
> Repo công khai: không ghi khóa, mật khẩu hay dữ liệu cá nhân.
EOF
)"
```

- **Một việc – một nhánh – một PR**; đẩy commit đầu là mở PR nháp ngay (`gh pr create --draft`).
- **Đụng tệp mà người/phiên khác đang giữ** (theo issue hoặc PR) thì hỏi trước (ghi vào issue của họ), đợi hoặc chia lại.
- CI `nhac-trung-tep` **chỉ nhắc** (bình luận trên PR), không chặn, và chỉ thấy được việc đã đẩy lên.
- **Nhật ký:** mỗi việc một tệp `docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md`; không thêm dòng vào tệp nhật ký cũ `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` (chỉ còn để tra cứu). Xem `docs/nhat-ky/viec/README.md`.

> `turbo.json` đặt `"agentGuidance": false` để `pnpm build` không tự sửa tệp này (R13).
