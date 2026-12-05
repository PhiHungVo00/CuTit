# Kế hoạch: Sắp xếp lại dự án (phương án C, gồm B) — cho phiên Sonnet thực thi

> **Spec:** `docs/superpowers/specs/2026-12-05-sap-xep-lai-du-an-design.md` (đọc trước, nhất là mục 0, 10, 11).
> **Điều kiện bắt đầu:** PR #94 và nhánh `claude/bold-albattani-705ba0` **đã vào `main`**. Kiểm bằng `git fetch origin && git branch -r --merged origin/main | grep bold-albattani-705ba0` và `gh pr view 94 --json state` (phải là `MERGED`). Chưa đủ thì dừng, báo phiên chính.
> **Người dùng đã chọn (05/12):** phương án C; giữ `am-thanh/ung-vien/`; không xóa gì ngoài git; có gom test trùng.

**Mục tiêu:** README và `docs/` nói đúng thực tế, hết mã lẫn trong `docs/`, các thư mục mã cùng một kiểu, các tệp mã lớn tách theo miền ở những chỗ tách được mà **không đổi hành vi**.

## Luật chung cho mọi đợt

- Mỗi đợt = **một nhánh, một PR**, rebase lên `main` mới nhất ngay trước khi bắt đầu. Làm theo thứ tự; đợt sau bắt đầu khi đợt trước đã gộp. **Dừng sau đợt nào cũng được**: không đợt nào phụ thuộc vào đợt sau nó.
- **Không đổi:** hành vi, contract (`packages/contracts/src/api/*`), đường dẫn API, `applicationId`/`appId` Capacitor, migration đã phát hành (`apps/gateway/drizzle/*`, hook chặn), tên gói, `exports` trong `package.json`, tên xuất công khai của mọi gói/MFE.
- **Không xóa tệp nào.** Chuyển bằng `git mv` (giữ lịch sử), không copy + xóa.
- **Cổng đường dẫn cũ:** sau khi chuyển, với mỗi đường cũ chạy
  `git grep -n -F "<đường cũ>" -- ':!docs/NHAT_KY_CHUYEN_DOI_MOBILE.md' ':!docs/nhat-ky/' ':!docs/superpowers/'` → phải **rỗng**.
  Nhật ký, nhật ký giai đoạn và spec/plan cũ giữ đường cũ (là lịch sử). **Không sửa dòng nhật ký cũ** (`merge=union` có thể nhân đôi tệp).
- **Cổng kiểm** trước khi mở PR, ghi số đo thật vào PR và nhật ký: `pnpm build`, `pnpm test`, `pnpm lint:boundaries`, size-limit host-shell. Với đợt có mã: chạy test gói liên quan **trước khi chuyển** để ghi số ca, sau khi chuyển số ca phải **bằng**. Cuối cùng skill `kiem-truoc-khi-gop`.
- `vi.mock('<đường>')` và `await import('<đường>')` trong test: TypeScript **không** kiểm chuỗi trong `vi.mock`, sót thì mock lặng lẽ không ăn. Sau mỗi đợt có mã: `git grep -n "vi.mock(" <thư mục>` và đối chiếu từng đường với tệp có thật.
- Mỗi đợt thêm **một dòng** nhật ký ở mục 0 của `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` (mới nhất ở trên), ghi "đã chuyển X → Y".
- Đợt ghi **`kien-truc`**: trước khi gộp, mở lượt rà `kien-truc` (Sonnet) trên PR. Đợt ghi **AVD**: chạy skill `thu-tren-emulator`.
- README (gốc, `docs/README.md`) cập nhật **trong cùng đợt** làm thay đổi cấu trúc, để dừng ở đâu tài liệu cũng đúng.
- **Không sửa `.gitignore`** cho các thư mục công cụ ở máy cho tới khi người dùng nói rõ (spec mục 8).

## Tổng quan thứ tự

| Đợt | Nội dung | Rủi ro | Rà/thử thêm |
|---|---|---|---|
| 1 | Sửa chữ: README, `docs/README.md`, AGENTS mục 1, mục lục `thiet-ke` | ~0 | — |
| 2 | Dọn `docs/`: mã ra `tools/`, bộ báo cáo, `tam/` → `nhan-vat/` | thấp | — |
| 3 | Ảnh bằng chứng → `docs/bang-chung/` | thấp | — |
| 4 | Gom test trùng `noEmojiIcons` | thấp | — |
| 5 | Chia `apps/mfe-path/src/` | thấp | chụp màn |
| 6 | host-shell: tệp lẻ ở gốc + chia `screens/` theo tab | thấp–vừa | e2e + **AVD** |
| 7 | Tách `schema.ts` theo miền | vừa (có bằng chứng tự động) | **`kien-truc`** |
| 8 | Tách `chat/groups.ts` | vừa | **`kien-truc`** |
| 9 | Rút khai báo cấp cao nhất khỏi `state/src/sync.ts` | vừa–cao | **`kien-truc`** + **AVD** |
| 10 | Rút khai báo cấp cao nhất khỏi `api-client/src/session.ts` | cao nhất | **`kien-truc`** + **AVD** |

Sát hạn: dừng sau đợt 6 hoặc 7. Đợt 9–10 bỏ được hoàn toàn.

---

## Đợt 1 — Sửa chữ (rủi ro ~0)

Nhánh gợi ý: `claude/refactor-1-readme`. **Tệp:** `README.md`, `docs/README.md`, `AGENTS.md` (chỉ mục 1), tạo `docs/thiet-ke/README.md`.

1. `README.md`: thay sơ đồ "6 MFE, 5 thư viện" bằng sơ đồ spec mục 7, **chỉ ghi những thư mục đang có thật** (`tools/` lúc này chỉ có `tts-local/`; `bao-cao/`, `bang-chung/` thêm ở đợt sau). Bỏ "Module Federation" ở bảng phân công, thay bằng "ghép MFE lúc build". Bảng M1–M5: đổi thành ghi chú "phân công ban đầu theo TDD; nhóm hiện có 4 người" (**không tự bịa tên**; không chắc thì hỏi phiên chính). Kiểm Quick Start còn đúng (bí mật ở `~/.becutit/gateway.env` theo AGENTS mục 6).
2. `docs/README.md`: viết lại thành bản đồ tài liệu theo phần `docs/` của spec mục 7, mỗi thư mục một dòng "chứa gì, khi nào đọc". Đánh dấu tài liệu chính thức: TDD docx, `KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`, nhật ký.
3. `AGENTS.md` mục 1: thêm dòng cho `apps/admin`, `apps/landing`, `apps/mfe-path`, `apps/mfe-social`, `packages/exercises` (mô tả lấy từ `index.ts`/`package.json`). Không sửa phần khác, không đụng khối turbo cuối tệp.
4. `docs/thiet-ke/README.md` (mới): bảng mỗi thư mục con (`anh-chup/`, `anh-chat-goi/`, `anh-dang-nhap/`, `anh-du-an-2/`, `anh-tinh-huong/`, `soi-fe/`, `am-thanh/` gồm `ung-vien/` = âm ứng viên chưa dùng, giữ lại, `v2/`, `v3/`; `ban-phac/`, `tam/`): chứa gì, đợt/ngày, mã nhật ký dẫn tới (`grep -n "<tên>" docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`). Liệt kê 11 tài liệu `.md` ở gốc `thiet-ke/` kèm một câu mô tả.

**Kiểm:** `pnpm build`, rồi `git diff AGENTS.md` chỉ có phần mình sửa (turbo có thể đụng tệp này). Xem các bảng md hiển thị đúng.

---

## Đợt 2 — Dọn `docs/` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-2-docs`. Đợt 1 phải gộp trước (2d sửa `docs/thiet-ke/README.md`).

**2a. Bộ báo cáo → `docs/bao-cao/`**
```bash
mkdir -p docs/bao-cao
git mv docs/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx docs/bao-cao/
git mv docs/02_Bao_cao_ky_thuat_TDD_UIT.pdf docs/bao-cao/
git mv docs/diagram_architecture_gof.png docs/bao-cao/
git mv docs/interactive_architecture.html docs/bao-cao/
git mv docs/BAO_CAO_AUDIT_MOBILE.md docs/nhat-ky/AUDIT-MOBILE.md
```
Sửa mọi chỗ nhắc (`git grep -l` từng tên; đã đếm: docx 5 tệp, pdf 5, png 8, html 5, audit 1), có `AGENTS.md` dòng "Tài liệu tham chiếu chuẩn" và `README.md`. Nếu `interactive_architecture.html` dẫn ảnh bằng đường tương đối, kiểm lại.

**2b. Kịch bản Python → `tools/tai-lieu-tdd/`**
```bash
mkdir -p tools/tai-lieu-tdd
git mv docs/scripts/*.py tools/tai-lieu-tdd/
```
**Chỉ đổi những dòng đang trỏ vào `docs/`** sang `docs/bao-cao/`; dòng trỏ gốc repo **giữ nguyên**. Đã rà: chỉ `build_complete_tdd_docx.py:969` (`docs_copy_path`) trỏ `docs/`; còn lại dùng `BASE_DIR` (`build_complete_tdd_docx.py:18,314,965`, `build_full_master_docx.py:18,315,463`) hoặc chuỗi tuyệt đối `r"c:\D\Kì cuối\…"` (`build_master_docx.py:207,594`, `generate_diagram.py:221`, `generate_clean_diagram.py:210`, `generate_docx.py:206,601`); tên biến thật: `master_docx_path`, `img_path`, `output_docx_path`. Đọc từng dòng, chuỗi nào có `\docs\` thì đổi. Thêm `tools/tai-lieu-tdd/README.md` 3–5 dòng: kịch bản sinh TDD docx và sơ đồ đợt đầu (04/10), `BASE_DIR` ghi cứng đường máy người dùng, không bảo trì. **Không chạy** kịch bản (ghi đè docx). Cổng đường cũ phủ cả `docs/README.md` (dòng nhắc `scripts/`, `build_complete_tdd_docx.py`).

**2c. Playwright chụp slide → `tools/chup-slide/`**
```bash
mkdir -p tools/chup-slide
git mv docs/slide-tinh-nang/chup-anh.spec.ts docs/slide-tinh-nang/chup-huy-hieu.spec.ts docs/slide-tinh-nang/chup-anh.config.ts tools/chup-slide/
```
- `chup-anh.spec.ts:15`: `const OUT = join(HERE, '../../docs/slide-tinh-nang/anh');`
- `chup-huy-hieu.spec.ts:12`: `join(__dirname, '../../docs/slide-tinh-nang/anh', '10-huy-hieu.png')`
- Import `../../apps/host-shell/node_modules/@playwright/test` trong config **giữ nguyên** (cùng độ sâu).
- Lệnh chạy ở chú thích đầu `chup-anh.spec.ts` và `docs/slide-tinh-nang/README.md` (dòng 5, 34) → `--config=../../tools/chup-slide/chup-anh.config.ts`.
- Văn xuôi cũ: `docs/slide-tinh-nang/bo-slide/project/slides/ghi-chu-chup.html:9`. `anh/manifest.json` là bằng chứng, để nguyên.
- Kiểm (không cần server): `pnpm --filter @vietlearning/host-shell exec playwright test --config=../../tools/chup-slide/chup-anh.config.ts --list` liệt kê được các ca.

**2d. `docs/thiet-ke/tam/` → `docs/thiet-ke/nhan-vat/`**
```bash
git mv docs/thiet-ke/tam docs/thiet-ke/nhan-vat
```
Sửa `apps/host-shell/scripts/make-icons.mjs` dòng 5 và 20, và `docs/thiet-ke/README.md`. Kiểm: `test -f docs/thiet-ke/nhan-vat/cutit-icon-app.webp`. **Không chạy `make-icons.mjs` theo bất kỳ cách nào** (không có `--help`; chạy không đối số ghi đè tài nguyên Android).

**2e.** Cập nhật `README.md` (`tools/tai-lieu-tdd/`, `tools/chup-slide/`, `docs/bao-cao/`) và `docs/README.md`.

**Kiểm:** cổng đường cũ cho `docs/scripts`, `docs/Bao_Cao_Thiet_Ke`, `docs/02_Bao_cao`, `docs/diagram_architecture_gof`, `docs/interactive_architecture`, `BAO_CAO_AUDIT_MOBILE`, `slide-tinh-nang/chup-`, `thiet-ke/tam`; rồi `pnpm build`, `pnpm test`, `pnpm lint:boundaries`.

---

## Đợt 3 — Ảnh bằng chứng → `docs/bang-chung/` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-3-bang-chung`.

Chuyển **nguyên thư mục, giữ tên** (để bảng đối chiếu chỉ là đổi tiền tố):
```bash
mkdir -p docs/bang-chung
for d in anh-chup anh-chat-goi anh-dang-nhap anh-du-an-2 anh-tinh-huong; do git mv docs/thiet-ke/$d docs/bang-chung/$d; done
```
- **Giữ** ở `thiet-ke/`: `soi-fe/` (là báo cáo soi giao diện có ảnh dẫn tương đối bên trong: `soi-fe/BAO-CAO.md:6`, `soi-fe/anh-p1/README.md:6`), `am-thanh/`, `ban-phac/`, `nhan-vat/`, các tệp `.md` và `.webp` lẻ.
- Tạo `docs/bang-chung/README.md`: mục đích (ảnh chụp kiểm thử theo đợt), bảng **đường cũ → đường mới** (`docs/thiet-ke/<tên>/` → `docs/bang-chung/<tên>/`) và câu "các dòng nhật ký trước 2026-12-05 dùng đường cũ; tra bảng này". Mỗi thư mục ghi mã nhật ký dẫn tới.
- Sửa tài liệu "sống" còn nhắc: `docs/thiet-ke/README.md`, `docs/README.md`, `README.md` (nếu có). Không sửa nhật ký, `docs/nhat-ky/*`, spec/plan cũ.
- Tìm thêm: `git grep -n -E "thiet-ke/(anh-chup|anh-chat-goi|anh-dang-nhap|anh-du-an-2|anh-tinh-huong)" -- ':!docs/NHAT_KY_CHUYEN_DOI_MOBILE.md' ':!docs/nhat-ky/' ':!docs/superpowers/'` phải rỗng. Kiểm cả `.claude/` và mã (`apps/`, `packages/`): hiện không có, nhưng phải chạy lại.

**Kiểm:** cổng trên; `pnpm build`.

---

## Đợt 4 — Gom test trùng `noEmojiIcons.test.ts` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-4-test-trung`.

Ba bản giống hệt từng byte: `apps/mfe-conversation/src/noEmojiIcons.test.ts`, `apps/mfe-speech-lab/src/...`, `apps/mfe-vision/src/...`. Tệp quét `join(__dirname)` (mã nguồn của chính MFE) tìm ký tự emoji.

1. Đặt hàm `expectNoEmojiIcons(dir: string)` (giữ nguyên logic: lọc `.ts/.tsx/.css`, bỏ `.test.`, regex `\p{Extended_Pictographic}`) trong một gói **cả ba MFE đã phụ thuộc sẵn**. Kiểm `package.json` của ba MFE: `@vietlearning/shared` có ở mfe-conversation và mfe-speech-lab; xem mfe-vision. Nếu không có gói chung sẵn có cho cả ba, **dừng và báo phiên chính** (không tự thêm phụ thuộc).
2. Xuất qua **subpath riêng cho test** (ví dụ `"./testing"` trong `exports`), **không** xuất từ `index.ts` (khỏi vào bundle; hàm dùng `node:fs`).
3. Mỗi MFE giữ `noEmojiIcons.test.ts` vài dòng: import hàm, gọi với `join(__dirname)`. Giữ nguyên tên `describe/it` để báo cáo test không đổi.
4. `listen.test.tsx` trùng ở mfe-conversation và mfe-learner: **không gộp** (mỗi bản kiểm `listen.tsx` riêng của MFE đó, và hai `listen.tsx` khác hành vi; spec mục 11).
5. Nếu `pnpm lint:boundaries` đỏ hoặc phải thêm phụ thuộc mới ⇒ bỏ đợt này, ghi lý do vào nhật ký.

**Kiểm:** test ba MFE (số ca bằng trước), cố ý thêm một emoji vào một tệp `.tsx` của mfe-vision → test đỏ → hoàn tác (chứng minh test vẫn bắt được); `pnpm lint:boundaries`, size-limit.

---

## Đợt 5 — Chia `apps/mfe-path/src/` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-5-mfe-path`.

1. Bảng tệp → thư mục (đã rà import):
   - `screens/`: `PathHome.tsx`, `LessonScreen.tsx`, `ReviewScreen.tsx`, `TestOutScreen.tsx`, `Page.tsx`, `DialectCard.tsx`, `GoalPanel.tsx`, cùng `PathHome.test.tsx`, `ReviewScreen.test.tsx`, **`celebration.test.tsx`** (import `./LessonScreen`, `./TestOutScreen` dòng 6–7: thực chất là test màn).
   - `motivation/` (đã có): `celebration.ts`, `useCountUp.ts` (+test), `reminders.ts`, `reminders.test.tsx`.
   - Giữ ở gốc: `App.tsx`, `main.tsx`, `index.ts`, `i18n.ts`, `vite-env.d.ts`.
2. Import phải đổi (ngoài `index.ts:5-8` và `App.tsx`):
   - `./i18n` → `../i18n`: `DialectCard.tsx:5`, `GoalPanel.tsx:5`, `LessonScreen.tsx:7`, `PathHome.tsx:6`, `ReviewScreen.tsx:8`, `TestOutScreen.tsx:7`, `reminders.ts:9`. **Không thay hàng loạt**: `motivation/Motivation.tsx:8` có `./i18n` nghĩa là `motivation/i18n.ts`, giữ.
   - `motivation/Motivation.tsx:6`: `'../Page'` → `'../screens/Page'`.
   - `GoalPanel.tsx:6`: `./reminders` → `../motivation/reminders`; `reminders.test.tsx:7`: `./GoalPanel` → `../screens/GoalPanel`.
   - import động: `PathHome.tsx:16` `import('./DialectCard')` giữ; `PathHome.tsx:18`, `LessonScreen.tsx:19`, `TestOutScreen.tsx:15` `import('./motivation/Motivation')` → `'../motivation/Motivation'`.
   - `vi.mock`: `PathHome.test.tsx:9`, `celebration.test.tsx:13` `'./reminders'` → `'../motivation/reminders'`; `celebration.test.tsx:15` `'./session/SessionRunner'` → `'../session/SessionRunner'`.
3. `src/index.ts`: **giữ nguyên tên xuất**, chỉ đổi `from`. Không ai ngoài `apps/mfe-path` import sâu vào `src/` (đã rà); `@source '../../../mfe-path/src'` trong `apps/host-shell/src/styles/app.css:18` quét cả thư mục con.

**Kiểm:** test mfe-path (số ca bằng trước), `pnpm build`, `pnpm lint:boundaries`, size-limit (tên chunk theo tên tệp nên không đổi; vẫn chạy). Skill `chup-man-hinh-app` chụp màn lộ trình + một bài học trước và sau, so bằng mắt.

---

## Đợt 6 — host-shell: tệp lẻ ở gốc + chia `screens/` theo tab (rủi ro thấp–vừa, **AVD**)

Nhánh gợi ý: `claude/refactor-6-host-shell`. Chạm khởi động app ⇒ e2e + AVD.

**6a. Chia `src/screens/` theo 4 tab của `src/shell/navMap.ts` + nhóm Cu Tít + nhóm chung.** Bảng gợi ý (xác nhận lại theo đường route trong `src/routes.tsx` và `TAB_BY_SEGMENT`):
- `screens/hoc/`: `Home.tsx` (+test), `HomeLookup.tsx`, `HomeMascot.tsx`, `PathHomeRoute.tsx`, `LessonRoute.tsx`, `TestOutRoute.tsx`, `HonorificScreen.tsx`, `CultureRoute.tsx`, `DialectRoute.tsx`
- `screens/luyen-tap/`: `PracticeHub.tsx`, `ReviewRoute.tsx`, `DrillRoute.tsx`, `SentenceRoute.tsx`, `ToneGymRoute.tsx`, `ToneLabRoute.tsx`
- `screens/ban-be/`: `FriendsRoute.tsx`, `SocialRoute.tsx`, `SocialSoonRoute.tsx`, `FriendCallRoute.tsx`
- `screens/ho-so/`: `ProfileRoute.tsx`, `ProgressRoute.tsx`, `SettingsRoute.tsx`, `OnboardingRoute.tsx`, `FeedbackRoute.tsx`, `feedbackContext.ts` (+test), `AuthRoute.tsx`, `PrivacyRoute.tsx` (+2 test), `DeleteAccountInfoRoute.tsx` (+test)
- `screens/cu-tit/`: `ChatRoute.tsx`, `RoleplayRoute.tsx`, `CallRoute.tsx`, `CameraRoute.tsx`
- `screens/chung/`: `LegacyRedirects.tsx`, `PushPrompt.tsx`

**6b. Tệp lẻ ở gốc `src/`:**
- `privacyI18n.ts`, `deleteAccountI18n.ts` → `screens/ho-so/`; `exploreI18n.ts` → `screens/luyen-tap/` (mỗi tệp chỉ một màn dùng).
- `notice.ts`, `NoticeBanner.tsx` → `src/notice/`; `useStudyTimer.ts` (+test) → `src/study/`.
- Giữ ở gốc: `App.tsx`, `main.tsx`, `routes.tsx`, `i18n.ts`, `pwaPrecache.test.ts`, `vite-env.d.ts`.

**Import phải đổi** (đã rà một phần, TypeScript báo phần còn lại):
- `src/routes.tsx`: 26 import lười `./screens/X` → `./screens/<nhóm>/X`. Sửa chú thích `routes.tsx:28` (nhắc `src/exploreI18n.ts`).
- Màn trong thư mục con: `../xxx` → `../../xxx` (ví dụ `../shell/...`, `../account/...`, `../i18n`).
- `DeleteAccountInfoRoute.tsx:3`, `PracticeHub.tsx:4`, `PrivacyRoute.tsx:3`: thành `./deleteAccountI18n`, `./exploreI18n`, `./privacyI18n`. Import động `DeleteAccountInfoRoute.test.tsx:34` `await import('../deleteAccountI18n')` → `'./deleteAccountI18n'`.
- `App.tsx` dòng 12, 13, 16 và `account/bootstrap.ts:12` cho `notice`, `NoticeBanner`, `useStudyTimer`.
- `vi.mock` trong mọi test đã chuyển.
- `.size-limit.cjs` đặt tên chunk theo tên tệp (`PathHomeRoute-*`…), không theo thư mục: không phải sửa, vẫn chạy kiểm.

**Kiểm:** test host-shell (số ca bằng trước), `pnpm build`, size-limit, `pnpm lint:boundaries`, e2e host-shell (`VITE_GATEWAY_URL=http://localhost:4000 pnpm --filter @vietlearning/host-shell build` rồi `pnpm --filter @vietlearning/host-shell e2e`, có `e2e/a11y.spec.ts`). Sau đó **`thu-tren-emulator`**: APK debug trên AVD, qua màn khởi động, mở mỗi tab một màn, màn Riêng tư, màn Luyện tập chung, một màn Cu Tít.

---

## Đợt 7 — Tách `schema.ts` theo miền (rủi ro vừa, **`kien-truc`**)

Nhánh gợi ý: `claude/refactor-7-schema`. Đụng DB ⇒ `kien-truc` rà trước khi gộp.

**Đích:** `packages/contracts/src/db/schema/` gồm các tệp miền; `packages/contracts/src/db/schema.ts` **giữ nguyên đường dẫn** (drizzle config, AGENTS, `exports["./db"]` → `dist/db/schema.js`, test gateway trỏ vào đó) và chỉ còn re-export.

**Nhóm gợi ý** (xác nhận theo khóa ngoại; bảng nào bị nhiều miền trỏ tới thì để ở miền gốc):
- `_chung.ts`: `bytea`, `ts`, `userRef` (hiện ở dòng 33–40). **Không** được lộ ra ngoài gói (xem bước kiểm 2).
- `nguoi-dung.ts`: `users`, `preferences`, `consents`, `refreshTokens`, `deletedAccounts` + `DELETED_REASONS`, `identities` + `IDENTITY_PROVIDERS`, `passwordCredentials`, `authChallenges` + `AUTH_CHALLENGE_KINDS`, `reservedUsernames`
- `hoc-tap.ts`: `sessions`, `messages`, `attempts`, `srsCards`, `srsReviews`, `placementSessions`, `contentItems`, `audioAssets`, `xpEvents`, `dailyActivity`, `lessonProgress`, `achievements`, `syncEvents`, `learnerProgress`
- `van-hanh.ts`: `usageLogs`, `aiUsage`, `aiGlobalUsage`, `auditEvents`, `blobDeletions`
- `ban-be.ts`: `socialProfiles`, `friendInvites`, `friendships`, `friendRequests`, `userBlocks`
- `chat.ts`: `conversations`, `conversationMembers`, `chatAttachments`, `chatMessages`, `chatReports`, `chatRestrictions`, `pushTokens`
- `goi.ts`: `calls`, `callParticipants`
- `quan-tri.ts`: `FEEDBACK_KINDS`, `FEEDBACK_STATUSES`, `STAFF_ROLES`, `feedbackReports`, `feedbackFiles`, `feedbackEvents`, `staffRoles`, `staffTotp`, `adminSessions`, `staffInvites`, `adminAuditLog`

Chuyển nguyên văn từng khối (kể cả chú thích đánh số), **không sửa định nghĩa cột/chỉ mục/ràng buộc**. Import giữa các tệp dùng đuôi `.js` như phần còn lại của gói.

**Bước 0 — thử khả thi trước khi chuyển hết** (drizzle-kit nạp `schema.ts` bằng bộ nạp riêng, có thể không hiểu import `./schema/x.js` trỏ về `.ts`):
1. Ghi bằng chứng gốc trên `main`: `pnpm --filter @vietlearning/gateway db:generate --name kiem-tach` phải báo không có thay đổi và không sinh tệp; lưu danh sách khóa xuất: `pnpm --filter @vietlearning/contracts build && node -e "import('./packages/contracts/dist/db/schema.js').then(m=>console.log(Object.keys(m).sort().join('\n')))" > <scratchpad>/khoa-truoc.txt`; nếu `drizzle-kit export` có trong bản 0.30.6 (`pnpm --filter @vietlearning/gateway exec drizzle-kit export --help`), lưu SQL toàn bộ ra `<scratchpad>/sql-truoc.sql`.
2. Chuyển thử **một** tệp miền (ví dụ `goi.ts`), chạy lại `db:generate`. Nếu drizzle-kit lỗi không nạp được: thử đổi `apps/gateway/drizzle.config.ts` sang `schema: '../../packages/contracts/src/db/schema/*.ts'` (đổi cấu hình, không đổi migration). Nếu cả hai cách đều không chạy ⇒ **bỏ đợt 7**, hoàn tác, ghi nhật ký.

**Kiểm (bắt buộc, dán kết quả vào PR):**
1. `pnpm --filter @vietlearning/gateway db:generate --name kiem-tach` báo **không có thay đổi** và `git status --porcelain apps/gateway/drizzle` **rỗng**. Nếu có tệp sinh ra: xóa tệp đó (chưa phát hành), tìm chỗ lệch, không gộp.
2. Danh sách khóa xuất của `dist/db/schema.js` **giống hệt** `khoa-truoc.txt` (`diff` rỗng): không thêm `userRef`/`ts`/`bytea`, không mất tên nào.
3. Nếu có `drizzle-kit export`: SQL sau **giống hệt** SQL trước.
4. `pnpm build`, `pnpm test` (test gateway chạy migration trên PGlite), `pnpm lint:boundaries`.
5. `kien-truc` rà PR.

---

## Đợt 8 — Tách `apps/gateway/src/services/chat/groups.ts` (rủi ro vừa, **`kien-truc`**)

Nhánh gợi ý: `claude/refactor-8-groups`.

- `groups.ts` **giữ nguyên đường dẫn** làm cửa (test gọi `../dist/services/chat/groups.js` ở `chat-groups.test.mjs:241,597`; `routes/chatGroups.ts:19`, `routes/chatSocial.ts:22`, `services/calls/calls.ts:16` import từ đó), chỉ còn `export { … } from './groups/xxx.js'` với **đúng** các tên đang xuất (`GroupOpts`, `appendSystemMessages`, `dissolveConversation`, `createGroup`, `addMembers`, `removeMember`, `leaveGroup`, `setTitle`, `setRole`, `transferOwner`, `deleteGroup`, `listMembers`, `listReaders`).
- `groups/noi-bo.ts`: hằng và hàm phụ không xuất (dòng 37–137: `unavailable`, `forbidden`, …, `lockGroup`, `countActive`, `friendsAmong`, `blockedWith`, bộ đếm `failures` + `assertNotThrottled`/`failUnavailable`, `precheckCandidates`, `assertFriendsUnblocked`). **`failures` (Map ở cấp mô-đun) phải nằm đúng một chỗ** để trạng thái chặn thử lại không bị nhân đôi.
- `groups/quan-ly.ts`: `appendSystemMessages`, `announce`, `defaultMuteLargeGroup`, `dissolveConversation`, `createGroup` … `deleteGroup` (dòng 138–472).
- `groups/truy-van.ts`: `encodeCursor`, `decodeCursor`, `requireGroupMember`, `listMembers`, `listReaders` (dòng 474–581).
- Chuyển nguyên văn, không đổi chữ ký hàm, thông điệp lỗi, mã lỗi.

**Kiểm:** test gateway (số ca bằng trước; đặc biệt `chat-groups.test.mjs`, `calls-review.test.mjs`, `chat-account-deletion.test.mjs`), `pnpm build`, `pnpm lint:boundaries`. `kien-truc` rà.

---

## Đợt 9 — Rút khai báo cấp cao nhất khỏi `packages/state/src/sync.ts` (rủi ro vừa–cao, **`kien-truc` + AVD**)

Nhánh gợi ý: `claude/refactor-9-sync`. Đồng bộ chạy lúc khởi động ⇒ AVD.

- **Không đụng** thân `startSync` (dòng 292–852) và trạng thái mô-đun `current` (258), `pausedReason` (264), `pauseSync`, `resumeSync`, `getSyncEngine`, `enqueueSyncEvent`: tất cả **ở lại `sync.ts`**.
- Rút ra `src/sync/` các khai báo **thuần** ở dòng 24–254: kiểu/giao diện (`NewSyncEvent`, `SyncStatus`, `SignOutResult`, `SyncTransport`, `SyncStorage`, `SyncOptions`, `SyncEngine`, kiểu nội bộ `Persisted`, `Shadow`, `ProgressShadow`…) → `sync/types.ts`; tính bóng/so sánh (`scalarsOf`, `scoreOf`, `initialProgressShadow`, `progressShadowOf`, `cardJson`, `shadowOf`, `coalesceKey`, `sameJson`) → `sync/shadow.ts`; `uuid`, `defaultStorage` → `sync/storage.ts`. Hằng `SYNC_STORAGE_KEY`, `CONSENT_VERSIONS`, `BATCH`, `TESTOUT` để nơi dùng nhiều nhất, xuất lại từ `sync.ts` nếu đang xuất.
- `sync.ts` xuất lại **đúng** các tên đang xuất (so bằng danh sách khóa `dist/sync.js` trước/sau như đợt 7). Subpath `./sync` trong `package.json` không đổi; `sync/` **không** được re-export từ `index.ts` (AGENTS: `./sync` không re-export từ `index.ts`).
- Nếu một hàm "thuần" hóa ra đọc biến mô-đun (`current`, `pausedReason`) ⇒ để nó lại `sync.ts`.

**Kiểm:** `pnpm --filter @vietlearning/state test` (số ca bằng trước: `sync.test.mjs`, `sync-merge.test.mjs`, `sync-progress.test.mjs`), danh sách khóa xuất giống hệt, `pnpm build`, `pnpm test`, size-limit (đồng bộ nạp lười, chunk không được lớn lên), e2e host-shell. **AVD**: đăng nhập khách, học một bài, tắt mạng → bật lại → tiến độ lên Gateway (xem skill `thu-tren-emulator` phần đồng bộ). `kien-truc` rà.

---

## Đợt 10 — Rút khai báo cấp cao nhất khỏi `packages/api-client/src/session.ts` (rủi ro cao nhất, **`kien-truc` + AVD**, bỏ được)

Nhánh gợi ý: `claude/refactor-10-session`. Đăng nhập + khởi động ⇒ AVD. Làm cuối, bỏ được mà không ảnh hưởng gì khác.

- **Không đụng** thân `createAuthSession` (dòng 170–599), trạng thái mô-đun `defaultGoogle` (161) + `setGoogleIdTokenProvider`, `singleton` (601) + `getAuthSession`/`resetAuthSessionForTest`: **ở lại `session.ts`**.
- Rút ra `src/session/`: kiểu (`UserChangeReason`, `UserChange`, `SignInResult`, `AuthSession`, `SessionOptions` và kiểu nội bộ) → `session/types.ts`; `AUTH_STORAGE_KEY`, `localStorageKV` và tiện ích lưu trữ thuần ở dòng 38–80 → `session/storage.ts`.
- `session.ts` xuất lại đúng các tên đang xuất (so danh sách khóa `dist/session.js` trước/sau). Subpath `./session` không đổi; vẫn **import lười** từ host-shell như hiện nay.

**Kiểm:** `pnpm --filter @vietlearning/api-client test` (số ca bằng trước: `session.test.mjs`, `session-account.test.mjs`, `update-required.test.mjs`), danh sách khóa xuất giống hệt, `pnpm build`, `pnpm test`, size-limit, e2e host-shell. **AVD**: mở app lần đầu (tạo khách), tắt/mở lại app (giữ phiên), đăng xuất rồi đăng nhập lại bằng mã khôi phục, để quá hạn access token rồi gọi API (làm mới token). `kien-truc` rà.

---

## Sau cùng (phiên chính)

- Rà tổng diff các PR: chỉ đường dẫn, chữ và chuyển khối nguyên văn; không thay đổi hành vi.
- Cập nhật bộ nhớ Claude: `team-split-and-deliverables` đang ghi bố cục 4 thư mục như đã dùng; thực tế PR #34 đóng không gộp.
- Phần ngoài repo (spec mục 5.4): không thuộc đợt nào; chỉ làm khi người dùng quyết.
- Viết bàn giao Codex dựa trên sơ đồ spec mục 7 (cập nhật theo các đợt đã thực sự gộp).
