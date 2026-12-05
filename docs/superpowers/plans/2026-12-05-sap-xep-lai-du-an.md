# Kế hoạch: Sắp xếp lại dự án (phương án B) — cho phiên Sonnet thực thi

> **Spec:** `docs/superpowers/specs/2026-12-05-sap-xep-lai-du-an-design.md` (đọc trước). **Chỉ bắt đầu khi người dùng đã duyệt phương án và trả lời các câu hỏi ở spec mục 8.**
> Nếu người dùng chọn A: chỉ làm Đợt 1. Nếu chọn C: làm hết B rồi viết kế hoạch riêng cho phần C (có `kien-truc`).

**Mục tiêu:** README và `docs/` nói đúng thực tế, hết mã lẫn trong `docs/`, `mfe-path` và gốc `host-shell/src` cùng kiểu với phần còn lại. Không đổi hành vi app.

**Luật chung cho mọi đợt**
- Mỗi đợt = **một nhánh, một PR**, rebase lên `main` mới nhất ngay trước khi bắt đầu. Làm theo thứ tự; đợt sau bắt đầu khi đợt trước đã gộp.
- Chuyển tệp bằng `git mv` (giữ lịch sử). **Không** dùng copy + xóa.
- **Cổng đường dẫn cũ:** sau khi chuyển, với mỗi đường dẫn cũ chạy `git grep -n -F "<đường cũ>" -- ':!docs/NHAT_KY_CHUYEN_DOI_MOBILE.md' ':!docs/nhat-ky/' ':!docs/superpowers/'` → phải **rỗng**. Nhật ký và spec/plan cũ được phép giữ đường dẫn cũ (là lịch sử). **Không sửa dòng nhật ký cũ** (`merge=union` có thể nhân đôi tệp).
- **Cổng kiểm** trước khi mở PR (ghi số đo thật vào PR và nhật ký): `pnpm build`, `pnpm test`, `pnpm lint:boundaries`, size-limit của host-shell; sau đó skill `kiem-truoc-khi-gop`.
- Mỗi đợt thêm **một dòng** nhật ký ở mục 0 của `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` (mới nhất ở trên), ghi "đã chuyển X → Y".
- Không đụng: `AGENTS.md` ngoài phần nêu ở Đợt 1 và 2, `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` (chỉ thêm dòng), `packages/contracts/src/db/schema.ts`, `apps/gateway/drizzle/*`, `apps/*/src/listen.tsx`.

---

## Đợt 1 — Sửa chữ: README, `docs/README.md`, AGENTS mục 1, mục lục `thiet-ke` (rủi ro ~0)

Nhánh gợi ý: `claude/refactor-1-readme`

**Tệp:** sửa `README.md`, `docs/README.md`, `AGENTS.md` (chỉ mục 1); tạo `docs/thiet-ke/README.md`.

1. `README.md`: thay sơ đồ "6 MFE, 5 thư viện" bằng sơ đồ ở spec mục 7 (ở đợt này `tools/` chỉ có `tts-local/`; hai thư mục `tools/` còn lại thêm ở Đợt 2). Bỏ chữ "Module Federation" ở bảng phân công, thay bằng "ghép MFE lúc build". Bảng M1–M5: đổi thành ghi chú ngắn "phân công ban đầu theo TDD; nhóm hiện có 4 người" (**hỏi phiên chính nếu không chắc cách ghi phân công**, đừng tự bịa tên người). Kiểm phần Quick Start còn đúng (`.env.example` → bí mật ở `~/.becutit/gateway.env` theo AGENTS mục 6).
2. `docs/README.md`: viết lại thành bản đồ tài liệu theo phần `docs/` của spec mục 7, mỗi thư mục một dòng "chứa gì, khi nào đọc". Đánh dấu tài liệu chính thức: TDD docx, `KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`, nhật ký.
3. `AGENTS.md` mục 1: thêm các dòng còn thiếu cho `apps/admin`, `apps/landing`, `apps/mfe-path`, `apps/mfe-social`, `packages/exercises` (mô tả lấy từ `index.ts`/`package.json` của từng cái). Không sửa phần khác, không đụng khối turbo ở cuối tệp.
4. `docs/thiet-ke/README.md` (mới): bảng mỗi thư mục con (`anh-chup/`, `anh-chat-goi/`, `anh-dang-nhap/`, `anh-du-an-2/`, `anh-tinh-huong/`, `soi-fe/`, `am-thanh/`, `ban-phac/`, `tam/`) với: chứa gì, đợt/ngày nào, mã nhật ký dẫn tới (tìm bằng `grep -n "<tên thư mục>" docs/NHAT_KY_CHUYEN_DOI_MOBILE.md`). Liệt kê 11 tài liệu `.md` ở gốc `thiet-ke/` kèm một câu mô tả.
5. `.gitignore` — **chỉ khi người dùng đồng ý** (spec câu hỏi 3): thêm một khối "Công cụ AI/editor trên máy" gồm `.agents/`, `.codex/`, `.mtui/`, `.omni-sidecar/`, `.tomni/`, `.playwright-mcp/`. Không xóa thư mục nào (việc xóa ở bản checkout chính do phiên chính làm theo lời người dùng).

**Kiểm:** `pnpm build` (bắt buộc vì hook/turbo có thể đụng AGENTS: chạy xong `git diff AGENTS.md` chỉ được có phần mình sửa). Mở các tệp md xem bảng hiển thị đúng. Không cần AVD.

---

## Đợt 2 — Dọn `docs/`: đưa mã ra `tools/`, gom bộ báo cáo, đổi tên `tam/` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-2-docs`

**2a. Bộ báo cáo → `docs/bao-cao/`**
```bash
mkdir -p docs/bao-cao
git mv docs/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx docs/bao-cao/
git mv docs/02_Bao_cao_ky_thuat_TDD_UIT.pdf docs/bao-cao/
git mv docs/diagram_architecture_gof.png docs/bao-cao/
git mv docs/interactive_architecture.html docs/bao-cao/
git mv docs/BAO_CAO_AUDIT_MOBILE.md docs/nhat-ky/AUDIT-MOBILE.md
```
Sửa mọi chỗ nhắc (tìm bằng `git grep -l` từng tên; đã đếm: TDD docx 5 tệp, pdf 5, png 8, html 5, audit 1), trong đó có `AGENTS.md` dòng "Tài liệu tham chiếu chuẩn" và `README.md`. Nếu `interactive_architecture.html` dẫn ảnh bằng đường tương đối, kiểm lại sau khi chuyển.

**2b. Kịch bản Python → `tools/tai-lieu-tdd/`**
```bash
mkdir -p tools/tai-lieu-tdd
git mv docs/scripts/*.py tools/tai-lieu-tdd/
```
Trong các kịch bản **chỉ đổi những dòng đang trỏ vào `docs/`** sang `docs/bao-cao/`; dòng nào đang trỏ gốc repo thì **giữ nguyên** (đổi sẽ làm khác hành vi). Đã rà: chỉ `build_complete_tdd_docx.py:969` (`docs_copy_path`) trỏ `docs/`; còn lại dùng `BASE_DIR` (`build_complete_tdd_docx.py:18,314,965`, `build_full_master_docx.py:18,315,463`) hoặc chuỗi tuyệt đối `r"c:\D\Kì cuối\…"` (`build_master_docx.py:207,594`, `generate_diagram.py:221`, `generate_clean_diagram.py:210`, `generate_docx.py:206,601`), tên biến thật là `master_docx_path`, `img_path`, `output_docx_path`. Đọc từng dòng, chuỗi nào có `\docs\` thì đổi. Cổng đường cũ phải phủ cả `docs/README.md` dòng 13–16 và 24 (nhắc `build_complete_tdd_docx.py`). Thêm `tools/tai-lieu-tdd/README.md` 3–5 dòng: sinh TDD docx và sơ đồ đợt đầu dự án (04/10), `BASE_DIR` ghi cứng đường dẫn máy người dùng, không bảo trì, giữ để tham khảo. **Không chạy** kịch bản (sẽ ghi đè docx).

**2c. Playwright chụp slide → `tools/chup-slide/`**
```bash
mkdir -p tools/chup-slide
git mv docs/slide-tinh-nang/chup-anh.spec.ts docs/slide-tinh-nang/chup-huy-hieu.spec.ts docs/slide-tinh-nang/chup-anh.config.ts tools/chup-slide/
```
- `chup-anh.spec.ts` dòng 15: `const OUT = join(HERE, '../../docs/slide-tinh-nang/anh');`
- `chup-huy-hieu.spec.ts` dòng 12: `join(__dirname, '../../docs/slide-tinh-nang/anh', '10-huy-hieu.png')`
- Import `../../apps/host-shell/node_modules/@playwright/test` trong config **giữ nguyên** (cùng độ sâu).
- Lệnh chạy ở chú thích đầu `chup-anh.spec.ts` và `docs/slide-tinh-nang/README.md` (dòng 5, 34) → `--config=../../tools/chup-slide/chup-anh.config.ts`.
- Kiểm nạp được cấu hình mà không cần server: `pnpm --filter @vietlearning/host-shell exec playwright test --config=../../tools/chup-slide/chup-anh.config.ts --list` phải liệt kê các ca chụp.

**2d. `docs/thiet-ke/tam/` → `docs/thiet-ke/nhan-vat/`**
```bash
git mv docs/thiet-ke/tam docs/thiet-ke/nhan-vat
```
Sửa `apps/host-shell/scripts/make-icons.mjs` dòng 5 (chú thích) và dòng 20 (đường mặc định) và mục lục `docs/thiet-ke/README.md` (từ Đợt 1). Kiểm: `test -f docs/thiet-ke/nhan-vat/cutit-icon-app.webp` và đọc lại dòng 20. **Không chạy `make-icons.mjs` theo bất kỳ cách nào**: kịch bản không có cờ `--help` (`--help` bị hiểu là đường ảnh), còn chạy không đối số sẽ ghi đè tài nguyên Android. Đợt 1 phải gộp trước (2d sửa `docs/thiet-ke/README.md` do Đợt 1 tạo).
Ghi chú văn xuôi cũ sau 2c, sửa cho đúng (không làm hỏng gì nếu sót): `docs/slide-tinh-nang/bo-slide/project/slides/ghi-chu-chup.html:9`. `anh/manifest.json` là bằng chứng, để nguyên.

**2e. Xóa `docs/thiet-ke/am-thanh/ung-vien/`** — **chỉ khi người dùng đã đồng ý** (spec câu hỏi 2). Trước khi xóa chạy lại `git grep -n "ung-vien"` → chỉ được ra chính thư mục đó; `git rm -r docs/thiet-ke/am-thanh/ung-vien`. Cập nhật `docs/thiet-ke/am-thanh/README.md` nếu nó nhắc.

**2f.** Cập nhật `README.md` (sơ đồ `tools/` thêm `tai-lieu-tdd/`, `chup-slide/`; `docs/bao-cao/`) và `docs/README.md`.

**Kiểm:** cổng đường dẫn cũ cho: `docs/scripts`, `docs/Bao_Cao_Thiet_Ke`, `docs/02_Bao_cao`, `docs/diagram_architecture_gof`, `docs/interactive_architecture`, `BAO_CAO_AUDIT_MOBILE`, `slide-tinh-nang/chup-`, `thiet-ke/tam`. Sau đó `pnpm build`, `pnpm test`, `pnpm lint:boundaries`. Không cần AVD (không đổi mã app).

---

## Đợt 3 — Chia thư mục `apps/mfe-path/src/` (rủi ro thấp)

Nhánh gợi ý: `claude/refactor-3-mfe-path`

1. Đọc `apps/mfe-path/src/` và lập bảng: tệp → thư mục đích. Khung đề xuất (điều chỉnh nếu import cho thấy khác):
   - `screens/`: `PathHome.tsx`, `LessonScreen.tsx`, `ReviewScreen.tsx`, `TestOutScreen.tsx`, `Page.tsx`, `DialectCard.tsx`, `GoalPanel.tsx` cùng `PathHome.test.tsx`, `ReviewScreen.test.tsx`, **và `celebration.test.tsx`** (nó import `./LessonScreen`, `./TestOutScreen` ở dòng 6–7, thực chất là test màn).
   - `motivation/` (đã có): `celebration.ts`, `useCountUp.ts` (+test), `reminders.ts`, `reminders.test.tsx` (import `./GoalPanel` ở dòng 7 → `../screens/GoalPanel`).
   - Các import đã rà sẵn phải đổi (ngoài `index.ts:5-8`, `App.tsx`):
     - `./i18n` → `../i18n` ở `DialectCard.tsx:5`, `GoalPanel.tsx:5`, `LessonScreen.tsx:7`, `PathHome.tsx:6`, `ReviewScreen.tsx:8`, `TestOutScreen.tsx:7`, `reminders.ts:9`. **Không** thay hàng loạt: `motivation/Motivation.tsx:8` cũng có `./i18n` nhưng nghĩa là `motivation/i18n.ts`, phải giữ.
     - `motivation/Motivation.tsx:6`: `'../Page'` → `'../screens/Page'`.
     - `GoalPanel.tsx:6`: `./reminders` → `../motivation/reminders`.
     - import động: `PathHome.tsx:16` `import('./DialectCard')` (giữ, cùng thư mục); `PathHome.tsx:18`, `LessonScreen.tsx:19`, `TestOutScreen.tsx:15` `import('./motivation/Motivation')` → `'../motivation/Motivation'`.
     - `vi.mock` (tsc **không** kiểm, sót thì mock lặng lẽ không ăn): `PathHome.test.tsx:9` và `celebration.test.tsx:13` `'./reminders'` → `'../motivation/reminders'`; `celebration.test.tsx:15` `'./session/SessionRunner'` → `'../session/SessionRunner'`. Sau khi chuyển, chạy `git grep -n "vi.mock(" apps/mfe-path/src` và đối chiếu từng đường với tệp có thật.
   - Giữ ở gốc: `App.tsx`, `main.tsx`, `index.ts`, `i18n.ts`, `vite-env.d.ts`.
2. `git mv` từng tệp, sửa import tương đối (tìm bằng TypeScript: `pnpm --filter @vietlearning/mfe-path build` sẽ báo lỗi import thiếu; hoặc dùng TypeScript LSP "find references").
3. `src/index.ts`: **giữ nguyên tên xuất** (`PathHome`, `LessonScreen`, `ReviewScreen`, `TestOutScreen`), chỉ đổi đường `from`. Host-shell không phải sửa.
4. `vi.mock('./...')` trong test cũng phải đổi đường tương đối (dễ sót: test vẫn chạy nhưng mock không ăn).

**Kiểm:** `pnpm --filter @vietlearning/mfe-path test` (số ca phải **bằng** trước khi chuyển: chạy trước, ghi số, chạy sau), `pnpm build`, `pnpm lint:boundaries`, size-limit host-shell (kích thước chunk không được đổi đáng kể). Tailwind: `apps/host-shell/src/styles/app.css` có `@source '../../../mfe-path/src'` (quét cả thư mục con); kiểm bằng e2e host-shell có màn lộ trình hoặc skill `chup-man-hinh-app` chụp màn lộ trình + một bài học, so với ảnh trước khi chuyển.

---

## Đợt 4 — Gom tệp lẻ ở gốc `apps/host-shell/src/` (rủi ro thấp, chạm host-shell ⇒ thử AVD)

Nhánh gợi ý: `claude/refactor-4-host-shell`

```bash
cd apps/host-shell/src
mkdir -p screens/i18n notice study
git mv deleteAccountI18n.ts exploreI18n.ts privacyI18n.ts screens/i18n/
git mv notice.ts NoticeBanner.tsx notice/
git mv useStudyTimer.ts useStudyTimer.test.ts study/
```
Sửa import: `screens/DeleteAccountInfoRoute.tsx` (+`.test.tsx`), `screens/PracticeHub.tsx`, `screens/PrivacyRoute.tsx` (và hai test `PrivacyRoute.*.test.tsx` nếu import), `App.tsx` (dòng 12, 13, 16), `account/bootstrap.ts:12`. Có import động `await import('../deleteAccountI18n')` ở `DeleteAccountInfoRoute.test.tsx:34` → `'./i18n/deleteAccountI18n'`. Sửa chú thích `routes.tsx:28` (nhắc `src/exploreI18n.ts`). Kiểm `vi.mock` trong test như Đợt 3. `pwaPrecache.test.ts` giữ ở gốc (kiểm cấu hình PWA toàn app).

**Kiểm:** `pnpm --filter @vietlearning/host-shell test` (số ca bằng trước), `pnpm build`, size-limit, `pnpm lint:boundaries`, e2e host-shell (theo AGENTS mục 4: build với `VITE_GATEWAY_URL=http://localhost:4000` rồi `e2e`). Sau đó skill **`thu-tren-emulator`**: build APK debug, mở trên AVD, qua được màn khởi động, màn Riêng tư (privacyI18n), màn Luyện tập (exploreI18n), thông báo banner nếu có.

---

## Đợt 5 (tùy chọn) — Gom `noEmojiIcons.test.ts`

Chỉ làm nếu người dùng không bỏ (spec câu hỏi 4). Ba bản giống hệt nhau ở `mfe-conversation`, `mfe-speech-lab`, `mfe-vision`. Đọc tệp trước: nếu nó quét mã nguồn của chính MFE bằng đường tương đối, chuyển phần logic thành hàm `expectNoEmojiIcons(dir)` trong một gói dùng chung đã là devDependency của cả ba (ví dụ `packages/ui` xuất từ subpath chỉ dành cho test, **không** xuất từ `index.ts` để khỏi vào bundle), mỗi MFE giữ một tệp test 3 dòng gọi hàm đó. Nếu việc này buộc thêm phụ thuộc mới hoặc đụng ranh giới MFE (`pnpm lint:boundaries` đỏ) ⇒ **bỏ đợt này**, ghi lý do vào nhật ký.

**Kiểm:** test ba MFE (số ca bằng trước), `pnpm lint:boundaries`, size-limit.

---

## Sau cùng (phiên chính)

- Rà tổng diff cả 4–5 PR: không có thay đổi hành vi, chỉ đường dẫn và chữ.
- Cập nhật bộ nhớ Claude: `team-split-and-deliverables` đang mô tả bố cục 4 thư mục như đã dùng; thực tế PR #34 đóng không gộp.
- Phần ngoài repo (spec mục 5.4) chỉ làm theo lời người dùng, trên bản checkout chính, không thuộc PR nào.
- Viết bàn giao Codex dựa trên sơ đồ spec mục 7.
