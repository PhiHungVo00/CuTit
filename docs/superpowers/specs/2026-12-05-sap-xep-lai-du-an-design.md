# Sắp xếp lại dự án cho dễ đọc (refactor cấu trúc) — đề xuất

> Ngày: 2026-12-05 · Người viết: phiên Opus lập kế hoạch · Trạng thái: **ĐÃ CHỌN PHƯƠNG ÁN C, chờ thực thi** (xem mục 10)
> Kế hoạch thực thi đi kèm: `docs/superpowers/plans/2026-12-05-sap-xep-lai-du-an.md`
> Phiên này chỉ đọc và viết hai tệp này (cùng một dòng nhật ký). Chưa chuyển hay xóa tệp nào.

## 0. Quyết định của người dùng (2026-12-05, chuyển qua phiên chính)

1. Làm **phương án C** (gồm cả B), chia đợt nhỏ, mỗi đợt một PR.
2. **Giữ** `docs/thiet-ke/am-thanh/ung-vien/` (có thể dùng sau); chỉ sắp chỗ nếu cần. Không xóa tệp nào trong repo.
3. Ba thứ ngoài git ở bản checkout chính: **chưa quyết xóa**; không đưa việc xóa vào đợt tự động nào.
4. **Có** gom các test trùng.

Ràng buộc phiên chính chuyển kèm: không đổi hành vi, contract, đường dẫn API, `applicationId`, migration đã phát hành; tách `schema.ts` phải chứng minh `db:generate` không sinh migration mới; đợt đụng DB/đăng nhập/đồng bộ cần `kien-truc` rà, đụng khởi động/native thì thử AVD; đợt rủi ro nhất xếp cuối để bỏ được mà phần còn lại vẫn trọn vẹn; chỉ bắt đầu sau khi PR #94 và nhánh `claude/bold-albattani-705ba0` đã vào `main`.

## 1. Vì sao làm

Người dùng thấy dự án "để linh tinh", muốn sắp lại cho dễ đọc trước khi viết bàn giao cho Codex. Đồ án sắp nộp nên điều quan trọng nhất là **không làm hỏng thứ đang chạy** (nhất là bản Android).

## 2. Mục tiêu và những gì không làm

**Mục tiêu**
- Người mới mở repo (bạn trong nhóm, thầy, Codex) đọc README là biết mỗi thư mục để làm gì, và README không nói sai.
- Thư mục `docs/` có bản đồ rõ: tài liệu nào là chính thức, cái nào là bằng chứng (ảnh chụp, âm mẫu), cái nào là bản cũ.
- Không còn **mã chạy được nằm lẫn trong `docs/`**.
- Gom vài tệp lẻ ở gốc thư mục mã cho cùng kiểu với các phần còn lại.
- Mỗi đợt thay đổi nhỏ, gộp riêng, hoàn tác được bằng một lần revert.

**Không làm (trong đề xuất khuyến nghị)**
- Không đổi tên gói `@vietlearning/*`, không đổi bố cục `apps/` + `packages/`.
- Không tách các tệp mã lớn chạm DB, đăng nhập, đồng bộ (xem mục 6).
- Không gộp các bản `listen.tsx` riêng của từng MFE (cố ý theo Nguyên tắc 7, chính chú thích trong tệp đã nói).
- Không xóa ảnh chụp, âm mẫu đang được nhật ký dẫn làm bằng chứng kiểm.
- Không dọn các thư mục ngoài git ở bản checkout chính khi chưa có lời đồng ý riêng (mục 5.4).

## 3. Hiện trạng (đã đo ngày 2026-12-05 trên `main` @ `998e051`)

| # | Phát hiện | Số đo / bằng chứng | Mức ảnh hưởng tới "dễ đọc" |
|---|---|---|---|
| H1 | **README gốc nói sai cấu trúc.** Ghi "6 MFE, 5 thư viện", vai trò M1–M5, nhắc Module Federation | Thực tế: 12 app (`admin`, `landing`, `mfe-path`, `mfe-social` không có trong README), 10 gói (`api-client`, `native`, `state`, `exercises` không có) | **Cao**: đây là thứ người ta đọc đầu tiên |
| H2 | **`docs/README.md` cũ.** Chỉ mô tả TDD docx, `scripts/`, `archive/`; nhắc "6 MFE, 9 bảng Drizzle, 5 thành viên" | `docs/` có 10 thư mục con, 582 tệp; README không nhắc `thiet-ke/`, `van-hanh/`, `phap-ly/`, `nhat-ky/`, `superpowers/`, `slide-tinh-nang/`, `d9-tts-mau/` | **Cao** |
| H3 | `AGENTS.md` mục 1 cũng thiếu `admin`, `landing`, `mfe-path`, `mfe-social`, `exercises` | so với `ls apps packages` | Trung bình (ảnh hưởng AI agent, kể cả Codex) |
| H4 | **`docs/thiet-ke/` nặng 44 MB, 416 tệp**, trộn 11 tài liệu đề xuất `.md` với 10 thư mục ảnh/âm thanh | `anh-chup/` 14,8 MB · `soi-fe/` 6,1 MB · `anh-du-an-2/` 4,5 MB · `am-thanh/` 149 tệp | Trung bình: khó tìm tài liệu giữa đống ảnh |
| H5 | **Mã nằm trong `docs/`** | `docs/scripts/*.py` (6 kịch bản sinh TDD docx/sơ đồ, đợt đầu dự án); `docs/slide-tinh-nang/chup-anh.spec.ts`, `chup-huy-hieu.spec.ts`, `chup-anh.config.ts` (Playwright, chạy từ host-shell bằng `--config=../../docs/slide-tinh-nang/...`) | Trung bình |
| H6 | Gốc `docs/` có 9 tệp lẫn kiểu: docx, pdf, png, html, 5 md | `Bao_Cao_...TDD_UIT.docx`, `02_Bao_cao_ky_thuat_TDD_UIT.pdf`, `diagram_architecture_gof.png`, `interactive_architecture.html`, `BAO_CAO_AUDIT_MOBILE.md`… | Thấp–trung bình |
| H7 | `apps/mfe-path/src/` để phẳng 25 tệp ở gốc, trong khi đã có thư mục con `motivation/ path/ review/ session/` | các MFE khác đều chia thư mục theo màn | Trung bình (một MFE trông khác hẳn phần còn lại) |
| H8 | `apps/host-shell/src/` có 7 tệp lẻ ở gốc | `deleteAccountI18n.ts`, `exploreI18n.ts`, `privacyI18n.ts` (mỗi tệp chỉ một màn trong `screens/` dùng), `notice.ts` + `NoticeBanner.tsx`, `useStudyTimer.ts` (+test) | Thấp |
| H9 | Thư mục ngoài git ở **bản checkout chính** (không phải worktree) | `.agents/` `.codex/` (công cụ Codex), `.mtui/` `.omni-sidecar/` `.tomni/` (công cụ khác), `.playwright-mcp/` (log 21/10), `apps/web-shell/` (4,5 MB, chỉ còn `dist/` + `node_modules/`, app đã bỏ), `So_Tay_...docx` ở gốc (đã có bản trong `docs/archive/`) | Cao với người mở thư mục trên máy, nhưng **không ảnh hưởng repo GitHub** |
| H10 | Kiểm thử để hai kiểu: app để test cạnh mã (`*.test.tsx`), gói để trong `test/` | 12 app vs 10 gói | Thấp, đã nhất quán theo loại; **giữ nguyên** |
| H11 | Tệp mã lớn nhất | `contracts/src/db/schema.ts` 1144 dòng · `state/src/sync.ts` 852 · `api-client/src/session.ts` 611 · `gateway/.../chat/groups.ts` 581 · `RealtimeHub.ts` 500 | Có, nhưng đều là phần DB/đăng nhập/đồng bộ/thời gian thực (mục 6) |
| H12 | `noEmojiIcons.test.ts` giống hệt từng byte ở 3 MFE | md5 trùng ở `mfe-conversation`, `mfe-speech-lab`, `mfe-vision` | Thấp |

**Về tài sản trong `docs/`** (so md5 với mọi tệp trong `apps/` và `packages/`, và tìm tên tệp/thư mục được nhắc ở đâu):
- 409/439 ảnh, âm trong `docs/` không được tệp nào nhắc **đích danh**, nhưng hầu hết thư mục chứa chúng được **nhật ký dẫn làm bằng chứng** (`anh-chup/du-an-1`, `anh-chup/dot2`, `anh-chat-goi`, `soi-fe/anh-p1`, `anh-du-an-2`, `anh-tinh-huong`, `anh-dang-nhap`). Xóa chúng là xóa bằng chứng "đã kiểm thế nào".
- `docs/thiet-ke/am-thanh/ung-vien/` (36 tệp, 130 KB): **không trùng tệp nào trong app, không ai nhắc tới**. Là các âm ứng viên trước khi chọn bản v2/v3.
- `docs/thiet-ke/am-thanh/v2` (18/59 trùng app) và `v3` (21/50 trùng app): bản nguồn có kịch bản sinh (`tao-am.py`) và README. Spec giao diện nhận diện dẫn `v3`.
- `docs/thiet-ke/tam/` (12 ảnh Cu Tít): 11/12 đã có bản y hệt trong app; `cutit-icon-app.webp` là ảnh gốc mặc định của `apps/host-shell/scripts/make-icons.mjs`. Tên thư mục "tam" (tạm) gây hiểu nhầm.
- `docs/d9-tts-mau/` (16 tệp, 5 MB): `apps/gateway/scripts/ai-stt-smoke.mjs` và `apps/landing/scripts/lay-am-thanh.mjs` dùng. **Giữ.**
- **Lưu ý:** xóa tệp chỉ làm gọn thư mục đang xem; dung lượng lịch sử git và bản clone **không giảm** (repo công khai, không viết lại lịch sử).

**Lịch sử liên quan:** ngày 23/11 đã thử tách mã thành 4 thư mục sở hữu (`01-nen-tang`…`04-am-thanh-tri-thuc`, PR #34). PR **đã đóng, không gộp** (nhật ký `GOM-25-11` ghi "đóng không gộp", không ghi lý do). Bộ nhớ của Claude vẫn mô tả cách tách này như đang dùng, tức là **đã cũ** (phiên chính nên sửa bộ nhớ). Đề xuất này không đưa lại cách tách đó vào phương án khuyến nghị.

## 4. Ba phương án

### A. Nhẹ — chỉ sửa chữ và chỉ đường (khoảng 1 đợt, ~1 giờ)
- Viết lại README gốc, `docs/README.md`, AGENTS.md mục 1 cho đúng thực tế (H1–H3), kèm sơ đồ thư mục (mục 7).
- Thêm `docs/thiet-ke/README.md` làm mục lục: mỗi thư mục ảnh/âm là gì, đợt nào, nhật ký dòng nào.
- Gợi ý `.gitignore` cho thư mục công cụ ở máy (H9), không xóa gì.
- **Rủi ro:** gần như không (không đụng mã). **Được:** giải quyết phần "đọc không hiểu" lớn nhất.
- **Không giải quyết:** mã trong `docs/`, `mfe-path` phẳng, gốc `docs/` lộn xộn.

### B. Vừa — A + chuyển chỗ có kiểm soát (khoảng 4–5 đợt nhỏ) ⭐ **khuyến nghị**
Mọi thứ của A, thêm:
- Đưa mã ra khỏi `docs/` (H5): `docs/scripts/` → `tools/tai-lieu-tdd/`; Playwright chụp slide → `tools/chup-slide/` (ảnh xuất ra vẫn ở `docs/slide-tinh-nang/`).
- Gom gốc `docs/` (H6): bộ báo cáo TDD (docx, pdf, png sơ đồ, html tương tác) → `docs/bao-cao/`; `BAO_CAO_AUDIT_MOBILE.md` → `docs/nhat-ky/`.
- Đổi `docs/thiet-ke/tam/` → `docs/thiet-ke/nhan-vat/` (sửa đường dẫn trong `make-icons.mjs`).
- Xóa duy nhất `docs/thiet-ke/am-thanh/ung-vien/` (không ai dùng, không ai nhắc) — **cần người dùng đồng ý**.
- Chia `apps/mfe-path/src/` theo màn (H7), `index.ts` giữ nguyên chữ ký nên host-shell không đổi.
- Gom tệp lẻ ở gốc `apps/host-shell/src/` (H8).
- Gom `noEmojiIcons.test.ts` (H12) thành một hàm kiểm dùng chung (tùy chọn, có thể bỏ).
- **Rủi ro:** thấp–vừa. Chỗ dễ hỏng: quên sửa đường dẫn ở tài liệu/skill/kịch bản; host-shell build cho Android. Mỗi đợt có cổng chặn `git grep` đường dẫn cũ phải rỗng + build/test/boundaries/size-limit; đợt chạm host-shell thì thử APK trên AVD.
- **Không giải quyết:** tệp mã lớn, ảnh bằng chứng vẫn nằm rải trong `thiet-ke/` (nhưng có mục lục).

### C. Sâu — B + tái cấu trúc mã (nhiều ngày, nên để **sau khi nộp**) ✅ **người dùng đã chọn**
Mọi thứ của B, thêm (phạm vi đã thu hẹp sau khi đọc kỹ mã, xem mục 11):
- Tách `schema.ts` theo miền thành `packages/contracts/src/db/schema/*.ts`; `schema.ts` giữ nguyên đường dẫn, chỉ còn re-export.
- Tách `apps/gateway/src/services/chat/groups.ts` (các hàm cấp cao nhất, không có trạng thái chung) thành thư mục `groups/`.
- `sync.ts`, `session.ts`: chỉ **rút các khai báo cấp cao nhất** (kiểu, hằng, hàm tiện ích thuần) ra tệp riêng; **không** chia thân closure `startSync` (dòng 292–852) và `createAuthSession` (170–599).
- Chuyển 5 thư mục ảnh bằng chứng (`anh-chup`, `anh-chat-goi`, `anh-dang-nhap`, `anh-du-an-2`, `anh-tinh-huong`) nguyên tên sang `docs/bang-chung/`; `soi-fe/` ở lại `thiet-ke/` (là báo cáo có ảnh dẫn tương đối bên trong). **Không sửa dòng nhật ký cũ**, thay bằng bảng đối chiếu đường cũ → mới.
- Chia `host-shell/src/screens/` (39 tệp) theo 4 tab của `shell/navMap.ts` + nhóm "Cu Tít".
- Gom các test trùng.
- **Rủi ro:** cao. `schema.ts` là nguồn sinh migration (`db:generate`, `drizzle.config.ts`); tách sai có thể sinh migration rỗng hoặc lệch. `sync.ts`/`session.ts` là đăng nhập và đồng bộ, lỗi chỉ lộ trên máy thật. Sửa đường dẫn cũ trong nhật ký dễ gây nhân đôi tệp do `merge=union`. Mỗi phần cần `kien-truc` rà.
- **Lý do không khuyến nghị lúc này:** công sức lớn, lợi ích khi chấm đồ án nhỏ (thầy đọc README, sơ đồ và chạy demo, ít khi mở `schema.ts`), rủi ro làm hỏng bản demo ngay trước hạn.

### So sánh nhanh

| | A Nhẹ | **B Vừa** | C Sâu |
|---|---|---|---|
| Người mới đọc hiểu repo | Tốt | **Tốt** | Tốt |
| `docs/` gọn | Có mục lục | **Có mục lục + gốc gọn + hết mã lẫn** | Gọn hẳn |
| Mã gọn | Không đổi | **mfe-path, host-shell gốc** | Toàn bộ |
| Rủi ro hỏng demo | ~0 | **Thấp** | Cao |
| Công | ~1 giờ | **~1 buổi (Sonnet, 4–5 PR)** | Nhiều ngày + rà kien-truc |

## 5. Bảng chuyển / xóa cụ thể (phương án B)

### 5.1 Chuyển bằng `git mv` (giữ lịch sử)

| Đường dẫn hiện tại | Đích | Lý do | Chỗ phải sửa đường dẫn cùng commit |
|---|---|---|---|
| `docs/scripts/*.py` (6 tệp, sửa lần cuối 04/10, `BASE_DIR` ghi cứng đường dẫn tuyệt đối trên máy) | `tools/tai-lieu-tdd/` + `README.md` ngắn ghi "kịch bản lịch sử, không bảo trì" | mã không thuộc `docs/` | `docs/README.md` (mục 2); đường lưu `.docx`/`.png` trong kịch bản đổi sang `docs/bao-cao/` (cùng đợt chuyển bộ báo cáo) |
| `docs/slide-tinh-nang/chup-anh.spec.ts`, `chup-huy-hieu.spec.ts`, `chup-anh.config.ts` | `tools/chup-slide/` | mã Playwright | import `../../apps/host-shell/node_modules/@playwright/test` giữ nguyên (cùng độ sâu 2 cấp); `join(__dirname, 'anh')` ở cả hai spec đổi thành `join(__dirname, '../../docs/slide-tinh-nang/anh')`; lệnh chạy trong chú thích đầu `chup-anh.spec.ts` và `docs/slide-tinh-nang/README.md` (dòng 5, 34) đổi thành `--config=../../tools/chup-slide/chup-anh.config.ts` |
| `docs/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx` | `docs/bao-cao/` | gom bộ báo cáo | 5 tệp nhắc tên: `AGENTS.md` (dòng "Tài liệu tham chiếu chuẩn"), `README.md`, `docs/README.md`, kịch bản `tools/tai-lieu-tdd/*.py` (đường xuất), còn lại tìm bằng `git grep` |
| `docs/02_Bao_cao_ky_thuat_TDD_UIT.pdf` | `docs/bao-cao/` | như trên | `git grep -l 02_Bao_cao` (5 tệp) |
| `docs/diagram_architecture_gof.png` | `docs/bao-cao/` | như trên | `git grep -l diagram_architecture_gof` (8 tệp, có kịch bản Python) |
| `docs/interactive_architecture.html` | `docs/bao-cao/` | như trên | `git grep -l interactive_architecture` (5 tệp) |
| `docs/BAO_CAO_AUDIT_MOBILE.md` | `docs/nhat-ky/AUDIT-MOBILE.md` | là nhật ký một đợt rà | 1 tệp nhắc |
| `docs/thiet-ke/tam/` | `docs/thiet-ke/nhan-vat/` | "tạm" gây hiểu nhầm, thực ra là ảnh gốc nhân vật | `apps/host-shell/scripts/make-icons.mjs` (dòng 5 và 20) |
| `apps/mfe-path/src/{PathHome,LessonScreen,ReviewScreen,TestOutScreen,Page,DialectCard,GoalPanel}.tsx` (+test) | `apps/mfe-path/src/screens/` | cùng kiểu MFE khác | `src/index.ts`, `src/App.tsx`, import nội bộ |
| `apps/mfe-path/src/{celebration,useCountUp,reminders}.ts` (+test) | `apps/mfe-path/src/motivation/` | đã có thư mục này | import nội bộ |
| `apps/host-shell/src/{deleteAccountI18n,exploreI18n,privacyI18n}.ts` | `apps/host-shell/src/screens/i18n/` | mỗi tệp chỉ một màn dùng | 4 tệp trong `screens/` |
| `apps/host-shell/src/{notice.ts,NoticeBanner.tsx}` | `apps/host-shell/src/notice/` | gom một tính năng | `App.tsx`, `account/bootstrap.ts` |
| `apps/host-shell/src/useStudyTimer.ts` (+test) | `apps/host-shell/src/study/` | gom | `App.tsx` |

### 5.2 Xóa

**Không xóa tệp nào** (quyết định 2). `docs/thiet-ke/am-thanh/ung-vien/` giữ nguyên chỗ; mục lục `docs/thiet-ke/README.md` ghi rõ đó là âm ứng viên chưa dùng.

### 5.3 Giữ nguyên, có lý do

| Đường dẫn | Lý do |
|---|---|
| `AGENTS.md`, `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` | Ghim bởi `merge=union` trong `.gitattributes`, bộ nhớ Claude, skill, agent và hàng chục chú thích mã |
| `docs/KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md`, `docs/QUY-TRINH-VIBE-CODING.md` | 17 và 2 tệp nhắc, AGENTS dẫn tên |
| `docs/superpowers/`, `docs/van-hanh/`, `docs/phap-ly/`, `docs/nhat-ky/` | Đã gọn; mã nguồn dẫn tới hàng chục chỗ |
| `docs/d9-tts-mau/` | Hai kịch bản dùng |
| Thư mục ảnh bằng chứng trong `docs/thiet-ke/` | Nhật ký dẫn làm bằng chứng kiểm; chỉ thêm mục lục |
| `docs/thiet-ke/am-thanh/v2`, `v3` | Bản nguồn có kịch bản sinh, spec dẫn |
| `docs/archive/` | Đúng vai trò lưu trữ |
| Đường dẫn `packages/contracts/src/db/schema.ts`, `apps/gateway/drizzle/*` | `drizzle.config.ts` và AGENTS trỏ đường này; ở C nội dung tách ra `schema/` nhưng tệp vẫn ở đó (re-export). Migration đã phát hành bị hook chặn sửa |
| `apps/*/src/listen.tsx` | Bốn bản **khác hành vi** (âm báo `cutit-noi` ở mfe-conversation, nhãn `listenSlowTo`, nút `Button`+`Icon` ở mfe-learner, chữ `0.75×` hay 🐢); gộp là đổi giao diện, trái ràng buộc "không đổi hành vi". Cũng đã có `packages/exercises/src/audio/SlowButton.tsx` cho lộ trình |
| Kiểu đặt test (app cạnh mã, gói trong `test/`) | Đã nhất quán theo loại |

### 5.4 Ngoài repo: bản checkout chính trên máy (không thuộc đợt nào của kế hoạch)

Các thư mục này **không có trên GitHub**, nằm ngoài worktree nên phiên Sonnet thực thi không đụng được. Người dùng quyết định riêng:

| Đường dẫn (trong `đồ án mobile/`) | Đề xuất |
|---|---|
| `.agents/`, `.codex/` | **Giữ** (có thể là cấu hình Codex, cần cho bàn giao); thêm vào `.gitignore` để khỏi hiện là "chưa theo dõi" |
| `.mtui/`, `.omni-sidecar/`, `.tomni/` | Thêm vào `.gitignore`; xóa nếu người dùng xác nhận không còn dùng công cụ đó |
| `.playwright-mcp/` (log 21/10) | Xóa được, đã bị bỏ qua sẵn |
| `apps/web-shell/` (chỉ còn `dist/`, `node_modules/`, 4,5 MB) | Xóa được: app đã gỡ khỏi repo, workspace không còn liệt kê |
| `So_Tay_Toan_Dien_Tech_Stack_Va_Kien_Truc_He_Thong.docx` ở gốc | Xóa được nếu giống bản trong `docs/archive/` (so md5 trước) |

## 6. Vì sao không tách tệp mã lớn bây giờ

`schema.ts`, `sync.ts`, `session.ts`, `groups.ts`, `RealtimeHub.ts` lớn nhưng chia khối rõ bên trong. Chúng nằm đúng các vùng AGENTS bắt `kien-truc` rà (DB, đăng nhập, đồng bộ, thời gian thực). Lỗi do tách ở đây thường không hiện trong test web mà chỉ lộ trên máy thật (đồng bộ, gọi điện). Để sau khi nộp, làm theo phương án C từng tệp một.

## 7. Sơ đồ thư mục sau phương án B (dùng cho README và bàn giao Codex)

```text
.
├── AGENTS.md                 # luật cho AI agent và lập trình viên
├── README.md                 # giới thiệu + sơ đồ này + cách chạy
├── apps/
│   ├── host-shell/           # app chính: khung, thanh tab, PWA, Capacitor Android, ghép MFE lúc build
│   ├── gateway/              # backend Fastify: AI (STT/TTS/LLM/Vision), tài khoản, đồng bộ, chat, gọi
│   ├── admin/                # trang quản trị (góp ý, báo cáo chat, nhật ký)
│   ├── landing/              # trang giới thiệu + tải APK
│   ├── mfe-path/             # lộ trình học, bài học, ôn tập, kiểm tra vượt cấp
│   ├── mfe-conversation/     # trò chuyện với Cu Tít, nhập vai
│   ├── mfe-practice/         # luyện tập thích ứng, ghép câu
│   ├── mfe-learner/          # hồ sơ, tiến độ, xếp lớp, cài đặt, tài khoản, bạn bè, góp ý
│   ├── mfe-speech-lab/       # biểu đồ thanh điệu, phương ngữ, phòng tập thanh
│   ├── mfe-vision/           # camera nhận diện vật
│   ├── mfe-knowledge/        # ma trận xưng hô, cẩm nang văn hóa
│   └── mfe-social/           # chat, nhóm, gọi thoại/video với bạn bè
├── packages/
│   ├── contracts/            # hợp đồng Zod + lược đồ Drizzle (nguồn sự thật API & DB)
│   ├── api-client/           # client Gateway có kiểu, phiên tài khoản khách
│   ├── state/                # kho người học Zustand, i18n, đồng bộ local-first
│   ├── ui/                   # design system, token, nhân vật Cu Tít
│   ├── native/               # cầu nối thiết bị (TTS, camera, thông báo, cập nhật APK)
│   ├── exercises/            # các dạng bài tập dùng chung
│   ├── content/              # dữ liệu khóa học, xưng hô (A6), phương ngữ (A7)
│   ├── audio-dsp/            # YIN F0 (A1), DTW (A2)
│   ├── shared/               # EventBus, SM-2 (A4)
│   └── prompts/              # PromptBuilder cho Cu Tít
├── tools/
│   ├── tts-local/            # máy chủ TTS chạy trên máy (dựng âm thanh 3 miền)
│   ├── tai-lieu-tdd/         # kịch bản sinh báo cáo TDD và sơ đồ (Python)
│   └── chup-slide/           # Playwright chụp ảnh cho slide tính năng
└── docs/
    ├── README.md             # bản đồ tài liệu
    ├── NHAT_KY_CHUYEN_DOI_MOBILE.md
    ├── KE_HOACH_PHAT_TRIEN_TOAN_DIEN.md · QUY-TRINH-VIBE-CODING.md
    ├── bao-cao/              # TDD docx, đề bài pdf, sơ đồ kiến trúc, mô phỏng html
    ├── superpowers/          # specs/ và plans/ của từng tính năng
    ├── thiet-ke/             # đề xuất thiết kế, bản phác, âm thanh nguồn, nhân vật (có README mục lục)
    ├── bang-chung/           # (C) ảnh chụp kiểm thử theo đợt + bảng đối chiếu đường cũ → mới
    ├── van-hanh/             # vận hành: backup, phát hành, TURN, FCM, sự cố
    ├── phap-ly/              # quyền riêng tư, đánh giá tác động
    ├── nhat-ky/              # nhật ký theo giai đoạn
    ├── slide-tinh-nang/      # bộ slide + ảnh chụp
    ├── d9-tts-mau/           # âm mẫu so sánh giọng đọc
    └── archive/              # bản thảo cũ
```

## 8. Câu hỏi cho người dùng — đã trả lời (xem mục 0)

Còn mở một ý nhỏ: thêm các thư mục công cụ (mục 5.4) vào `.gitignore` hay không. Câu trả lời số 3 chỉ nói chưa xóa, nên kế hoạch **không** sửa `.gitignore` cho tới khi người dùng nói rõ.

## 9. Rủi ro và cách chặn

| Rủi ro | Cách chặn |
|---|---|
| Quên sửa đường dẫn sau khi chuyển tệp | Cổng bắt buộc mỗi đợt: `git grep -n "<đường cũ>"` phải rỗng (trừ dòng nhật ký cũ, xem dưới) |
| Sửa dòng nhật ký cũ gây nhân đôi tệp (`merge=union`) | **Không sửa dòng nhật ký cũ**; đường dẫn cũ trong nhật ký giữ nguyên làm lịch sử, chỉ thêm dòng mới ghi "đã chuyển X → Y" |
| Host-shell build Android hỏng | Đợt chạm host-shell: `pnpm build`, size-limit, rồi skill `thu-tren-emulator` (APK + AVD) |
| Xung đột với PR đang mở | Mỗi đợt rebase lên `main` mới nhất ngay trước khi chuyển; đợt chuyển `docs/` làm khi không có PR khác đang sửa cùng tệp |
| Tailwind không quét được lớp CSS sau khi chuyển tệp mfe-path | `@source '../../../mfe-path/src'` quét cả thư mục con; vẫn kiểm bằng ảnh chụp màn lộ trình |

## 10. Thứ tự thực thi phương án C (rủi ro tăng dần, cắt được ở bất kỳ ranh giới nào)

Mỗi đợt là một PR độc lập, gộp xong mới sang đợt sau. Dừng sau bất kỳ đợt nào thì `main` vẫn chạy được và tài liệu vẫn đúng (README được cập nhật theo từng đợt). Đợt rủi ro nhất nằm cuối.

| Đợt | Nội dung | Vùng | Rủi ro | Rà / thử thêm |
|---|---|---|---|---|
| 1 | README gốc, `docs/README.md`, AGENTS mục 1, mục lục `docs/thiet-ke/README.md` | chữ | ~0 | — |
| 2 | Dọn `docs/`: mã ra `tools/`, bộ báo cáo vào `docs/bao-cao/`, `tam/` → `nhan-vat/` | tài liệu + 1 kịch bản | thấp | — |
| 3 | Ảnh bằng chứng → `docs/bang-chung/` + bảng đối chiếu | tài liệu | thấp | — |
| 4 | Gom test trùng (`noEmojiIcons.test.ts` ×3) | test | thấp | — |
| 5 | Chia `apps/mfe-path/src/` | 1 MFE | thấp | chụp màn lộ trình |
| 6 | Gom tệp lẻ gốc `host-shell/src/` + chia `screens/` theo tab | host-shell | thấp–vừa | e2e + **AVD** |
| 7 | Tách `schema.ts` theo miền (re-export) | **DB** | vừa, có bằng chứng tự động | **`kien-truc`**; `db:generate` không sinh migration |
| 8 | Tách `chat/groups.ts` | Gateway, DB | vừa | **`kien-truc`** |
| 9 | Rút khai báo cấp cao nhất khỏi `state/src/sync.ts` | **đồng bộ, khởi động** | vừa–cao | **`kien-truc`** + **AVD** |
| 10 | Rút khai báo cấp cao nhất khỏi `api-client/src/session.ts` | **đăng nhập, khởi động** | cao nhất | **`kien-truc`** + **AVD** |

Nếu sát hạn nộp: dừng sau đợt 6 (toàn bộ phần dễ đọc mà người chấm nhìn thấy), hoặc sau đợt 7 (có bằng chứng tự động). Đợt 9–10 có thể bỏ hẳn mà không ảnh hưởng phần còn lại: không đợt nào trước phụ thuộc vào chúng.

## 11. Đã loại khỏi C sau khi đọc kỹ mã (và lý do)

| Ý ban đầu | Lý do loại |
|---|---|
| Gộp 4 bản `listen.tsx` | Bốn bản khác hành vi (mục 5.3); gộp là đổi giao diện |
| Chia thân `startSync` (560 dòng) và `createAuthSession` (430 dòng) | Là closure giữ trạng thái chung (`current`, hàng đợi, khóa làm mới token); tách ra phải truyền trạng thái qua tham số, tức là viết lại logic, không còn là chuyển chỗ. Lỗi chỉ lộ trên máy thật (đồng bộ, đăng nhập) |
| Tách `RealtimeHub.ts` | Một lớp duy nhất (dòng 77–500); tách phương thức phải đổi cấu trúc lớp. Chỉ có ~70 dòng kiểu ở đầu tệp, lợi quá nhỏ |
| Tách lại 4 thư mục sở hữu (PR #34) | Đổi đường dẫn của mọi app/gói, đụng cấu hình workspace, CI, Capacitor, `@source` Tailwind, tài liệu; PR cũ đã đóng không gộp. Cần người dùng yêu cầu riêng nếu vẫn muốn |
| Sửa đường dẫn trong dòng nhật ký cũ | `merge=union` có thể nhân đôi tệp; thay bằng bảng đối chiếu ở `docs/bang-chung/README.md` |
