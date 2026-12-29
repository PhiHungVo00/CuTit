# Checklist cuối dự án: việc để dành, ghi 09/12/2026

Quy tắc của chủ dự án: việc cần **máy thật, tài khoản (Azure, Cloudflare, Neon, Apple) hoặc triển khai thật** để dành cho cuối cùng. Tệp này gom lại để sau này biết còn gì và làm theo thứ tự nào. Không mục nào ở đây đã được triển khai hay thử trên máy thật.

Trạng thái PR (12/12/2026): #136 và #134 đã gộp vào `main`; #137 gộp qua #150; #132 gộp qua #151 (migration `0014_push_call_actions` sau `0013_content_authoring`); #138 đã đóng; #123 đã đóng, phần mã còn lại ở #152; #119 chưa gộp.

## 1. iOS (PR #124)

Tài liệu gốc: `docs/van-hanh/IOS-THIET-LAP.md` (trong #124), kế hoạch `docs/superpowers/plans/2026-12-02-mo-rong-ios.md`.

**Chưa kiểm:** dự án Xcode sinh bằng `cap add ios` trên Linux, **chưa build trên macOS lần nào**; workflow `.github/workflows/ios.yml` chưa chạy.

Khi có Mac (hoặc chạy CI macOS), kiểm theo thứ tự:
- [ ] Chạy tay Actions → `iOS Simulator` (Xcode `16.4`). Đọc log, sửa lỗi build.
- [ ] Rồi chạy lại với Xcode `26.3`: App Store/TestFlight bắt Xcode 26+ từ 28/04/2026. Nếu Capacitor 7 không build được thì phải nâng Capacitor 8 cho cả Android lẫn iOS.
- [ ] Trên Mac: `pnpm install`, `pnpm --filter @vietlearning/host-shell ios:sync`, `ios:open`, Run trên iPhone ảo.
- [ ] Nghi ngờ lỗi pod: `@capacitor-community/text-to-speech` ^6 với Capacitor 7.
- [ ] Bấm thử micro, camera, thư viện ảnh (hộp xin quyền hiện đúng chữ tiếng Việt); xem tai thỏ và thanh home có che nút không.
- [ ] Đặt `CORS_ORIGIN` có thêm `capacitor://localhost` trên Gateway thật trước khi thử iOS với Gateway thật.
- [ ] Kênh cập nhật trên iOS là `web` (không tự tải bản cài): xác nhận không hiện nút tải APK.

**Chưa làm (cần Apple Developer, 99 USD/năm hoặc trường xin miễn phí):** đăng nhập Google iOS (OAuth client iOS), push iOS (đổi `push_tokens.platform` và `PushTokenSchema`, cần migration mới và APNs `.p8` trong Firebase), mở Cài đặt (Swift), CallKit/PushKit cho cuộc gọi khi app đóng (cần spec riêng và iPhone thật), icon/splash iOS (đang là mặc định Capacitor), ký + TestFlight. Bảng U1–U7 ở tài liệu gốc. Không commit `.p8`, `.p12`, `.mobileprovision`, `GoogleService-Info.plist`.

## 2. Thông báo cuộc gọi Android cho APK cũ (PR #151 thay #132)

**Chưa triển khai.** Mã đã gộp vào `main` qua PR thay thế #151.

- Mục 1 và 2 của PR #92 (nonce cho intent Từ chối, `call_end` thu thông báo) đã nằm sẵn trong #115, #132 không đổi gì.
- Mục 3: app mới gửi `callActions: true` khi đăng ký token; Gateway lưu `push_tokens.call_actions` (mặc định `false`). Token chưa có cờ (APK cũ) nhận tin FCM kèm khối `notification` (không nút, chạm là mở app) và không nhận `call_end`. Máy mới vẫn nhận tin chỉ-dữ-liệu.

Làm khi cuối dự án, theo thứ tự:
- [ ] Làm theo thứ tự triển khai ở mục 5: `PushTokenSchema` là strict, Gateway cũ từ chối trường `callActions` (APK mới sẽ không đăng ký được push).
- [ ] Chạy migration `0014_push_call_actions` sau `0013_content_authoring` trên Neon thật (có sao lưu hoặc tạo nhánh trước).
- [ ] Chạy toàn bộ bộ test gateway (lần trước quá thời gian nên chưa chạy).
- [ ] Thử trên emulator/máy thật (skill `thu-tren-emulator`): APK cũ + Gateway mới có thấy cuộc gọi đến; APK mới có nút Nhận/Từ chối; người gọi dập máy thì APK mới thu thông báo.
- [ ] Hạn chế đã biết, chấp nhận: thông báo của APK cũ không tự thu khi người gọi dập máy. `appBuild` không phân biệt APK cũ/mới (vẫn 1.0.0) nên mới cần cờ rõ ràng.

## 3. Gateway Azure + Cloudflare Tunnel (PR #119)

Kế hoạch: `docs/superpowers/plans/2026-12-04-gateway-azure.md`. Runbook: `deploy/azure/README.md` (trong #119).

Đã có: `deploy/azure/*`, `pack-release.mjs`, workflow `gateway-release.yml`, test tĩnh; `update.sh` thử cục bộ 5 ca.

Còn lại:
- [x] **Task 1: cho Neon ngủ được.** Đã có trên `main`: `calls.sweepIfNeeded()` (`apps/gateway/src/app.ts`) không đụng DB khi không có cuộc gọi mở. Chưa đo trên Neon thật. Ghi chú cũ: Quét cuộc gọi mỗi 5 giây giữ Neon thức, có thể vượt hạn mức 100 CU-giờ/tháng. Làm bằng `sua-nho`, `kien-truc` rà (đụng DB). Việc code này **không cần tài khoản**, nên nên làm sớm.
- [ ] **Đã sửa trên nhánh #119, chưa thử trên máy ảo thật:** lệnh `sudo sed` trong `deploy/azure` đưa khóa vừa sinh vào đối số dòng lệnh, có thể lọt vào log sudo. Ghi khóa qua stdin hoặc qua tệp tạm có quyền `600`.
- [ ] **Đã sửa trên nhánh #119, chưa thử trên máy ảo thật:** tài khoản dịch vụ `becutit` có quyền ghi thư mục chứa `update.sh`, trong khi quy trình chạy script đó bằng sudo. Để thư mục thuộc `root` và bỏ quyền ghi của `becutit` ở đó.
- [ ] Cả hai bản sửa cần thử trên máy ảo Azure thật trước khi gộp #119, nên để làm vào đợt cuối.
- [ ] Rà `kien-truc` (bảo mật máy chủ) và `kiem-truoc-khi-gop` trước khi gộp.
- [ ] Chưa kiểm: `bootstrap.sh` + service trên Ubuntu 24.04 thật; workflow trên GitHub.
- [ ] **[Người dùng] bước tài khoản:** máy ảo Azure for Students, tên miền, Cloudflare Tunnel, Neon (nhánh `thu-ha-tang`). Chi tiết từng bước trong `deploy/azure/README.md`. Claude không đăng nhập hộ.
- [ ] Triển khai thật **một lần**, sau khi Dự án 4 Task 15–19 đã gộp. Trước đó chỉ chạy bản thử với `api-thu.<tên miền>` trên nhánh Neon `thu-ha-tang`.
- [ ] Khi triển khai thử: `HOST=127.0.0.1` + tường lửa chỉ mở 22 (trustProxy), `req.ip` sau tunnel, cổng 465 Gmail bị Azure chặn, Neon thật sự ngủ sau 48 giờ (Review Focus trong kế hoạch).
- [ ] Thêm `capacitor://localhost` vào `CORS_ORIGIN` nếu thử iOS.
- [ ] Triển khai Gateway và phát APK theo thứ tự ở mục 5.

## 4. Quản trị soạn bài: kế hoạch hoàn thành Task 5–16 (PR #134)

Kế hoạch gốc: `docs/superpowers/plans/2026-12-03-quan-tri-soan-bai.md` (có các bước TDD chi tiết cho từng task). Task 1–7 đã vào `main`, gồm phát hành, tải gói về app và API soạn/duyệt. Task 8 bổ sung giao diện trên worktree `codex-queue-wave1`.

### Rào cản phải biết trước khi làm
1. **Ngân sách gói đầu host-shell còn ~80 B** (67.42/67.5 kB). Mọi mã Task 6 phải nằm trong chunk lười; `main.tsx` chỉ được thêm vài dòng (`setRuntimeAppBuild`, một `import()` động). Nếu vượt thì phải xin chủ dự án nới ngưỡng, không tự nới.
2. **Giao diện Quản trị.** Task 8 dùng lại khung Bàn điều hành bản sáng đã có trong `apps/admin`. Task 9 tiếp tục theo cùng giao diện.
3. Migration `0013_content_authoring` và `0014_push_call_actions` đã vào `main` theo thứ tự 0013, 0014. Task 7+ cần migration mới thì dùng `0015` trở đi, kiểm lại journal lúc đó.
4. Bảng mới có FK tới `users` phải thêm vào `USER_TABLE_RULES` ở `apps/gateway/src/services/auth/merge.ts`.
5. Unit `u0a` (Nhập môn) và chữ/vần/âm tiết/tranh/hội thoại của nó đang `reviewed:false` nên không vào bản phát hành 1. Duyệt (Task 7–8) rồi phát hành lại.
6. Khi Task 7 sửa `requireAdmin` (nhận mảng vai trò) cần `kien-truc` rà quyền.

### Thứ tự đề nghị
| Bước | Task | Cần gì | Chạm giao diện? | Ghi chú |
|---|---|---|---|---|
| A | 5 Ảnh chụp bản phát hành làm bản mang sẵn | Gateway dev đã seed | Không | Làm đầu. Diff ngoài thứ tự khóa nghĩa là Task 3/4 sai. |
| B | 6 Đồng bộ ở app | Task 5 | Không thấy được | Rủi ro ngân sách 80 B. Soi kỹ điểm 2 và 3 trong "Điểm cần soi" của kế hoạch (đang giữa bài, thẻ SM-2 của từ ngừng dùng). Thử emulator để cuối. |
| C | 7 API soạn và duyệt | Task 4 | Không | AuditLog `content.*`; `kien-truc` rà quyền. |
| D | 8–9 Trang Nội dung, Unit và bài, Phát hành | Task 7 và khung Bàn điều hành | Có (chủ dự án xem ảnh) | Task 8 có giao diện. Trang Phát hành thuộc Task 9. |
| E | 10 BlobStore + R2 | Task 4 | Không | Code làm được; chạy R2 thật cần tài khoản Cloudflare: để cuối. |
| F | 11 Tranh, 12 Âm thanh | Task 10 | Có (trình sửa) | 12 thu âm cần micro thật. |
| G | 13 Nhập tệp (+13b xuất JSON) | Task 7 | Có | Đủ độc lập, có thể làm song song với E nếu đủ chỗ. |
| H | 14 Trạm TTS, 15 Nhập bằng AI | Task 10, 12 | Ít | 14 chạy trên máy cá nhân (VieNeu-TTS), 15 cần khóa LLM; để cuối. |
| I | 16 Kiểm cuối | Tất cả | | `/security-review`, `kien-truc`, `kiem-truoc-khi-gop`, emulator, báo cáo giai đoạn. |

### Task 10 — Cloudflare R2

- [ ] **[Người dùng] bước tài khoản.** Tạo bucket riêng tư để thử trên Cloudflare R2 và cấp API token giới hạn đọc, ghi, liệt kê, xóa object trong bucket đó.
- [ ] Đặt `BLOB_PROVIDER=r2`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` trong môi trường Gateway. Sao lưu và chuyển các khóa đang dùng từ kho `fs` nếu môi trường đã có dữ liệu cần giữ.
- [ ] Thử trên bucket thử nghiệm với dữ liệu mẫu. Kiểm ghi, đọc theo đoạn, xóa, `/audio`, `/media` và xác nhận các job dọn góp ý/chat giữ nguyên `content/`.

### Task 8 — kiểm với Gateway triển khai và thiết bị

Đã kiểm ngày 12/12/2026 trên worktree `codex-queue-wave1`: e2e admin đạt 5/5 bằng lệnh chuẩn `pnpm --filter @vietlearning/admin e2e` (repo ghim pnpm 12.9.1, chạy qua `corepack pnpm`), gồm ca `content.spec.ts` soạn từ, xếp unit/bài/bài tập và xem trước từ nháp. Ca này **giả lập Gateway bằng `page.route`**, chưa chạy giao diện Task 8 với Gateway thật; ảnh chụp tại `docs/anh-soan-bai/t8/` (dữ liệu mẫu).

- [ ] Chạy giao diện Task 8 với Gateway thật ở môi trường dev (PGlite đã seed bằng `content:seed`, tài khoản editor/reviewer qua API Task 7): lưu nháp, gửi duyệt, trả về, duyệt, xung đột 409 khi hai người cùng sửa, và nhật ký `content.*`. Kiểm cả khi đóng xem trước thì nguồn nội dung trong trang quản trị trở lại bản cũ.
- [ ] Trên môi trường thử với dữ liệu mẫu, dùng tài khoản editor và reviewer riêng để lưu nháp, gửi duyệt, trả về kèm lý do rồi duyệt lại. Kiểm quyền support, xung đột khi lưu và nhật ký `content.*`.
- [ ] Xem trước bài có tranh và âm thanh từ Gateway triển khai. Thử thu giọng trên thiết bị thật với dạng luyện thanh và nói lại câu. Kiểm khi thiếu ảnh, thiết bị từ chối mic và sau khi đóng xem trước.
- [ ] Sau Task 9, thử từ giao diện duyệt và phát hành một bài mẫu đến APK trên thiết bị. Xác nhận gói mới chỉ có hiệu lực ở bài kế tiếp, cả khi app đang làm bài.

### Task 9 — phát hành và quay lại

Tạm dừng ở bước kiểm dung lượng ngày 12/12/2026. Mở Tin nhắn lần đầu đo **57,66 kB gzip** với trần **57,6 kB**, vượt **55 B**. Giữ nguyên trần.

- [x] Sau khi qua size-limit, nối kiểm thử admin với app web và Gateway PGlite cục bộ. Dùng hai tài khoản riêng để soạn và duyệt một từ, đưa từ vào bài, phát hành và xác nhận app đang mở chỉ thấy từ mới ở lần mở bài kế tiếp.
- [ ] Trên Gateway triển khai với dữ liệu mẫu, kiểm quyền editor/reviewer/owner, lịch sử và nhật ký phát hành. Thử quay lại một bản cũ, xác nhận bản được chọn xuất hiện dưới số mới và bản cũ vẫn còn trong lịch sử.
- [ ] Trên thiết bị thật, thử phát hành và quay lại khi APK đang giữa bài. Xác nhận câu hỏi, đáp án và tiến độ của bài đang làm giữ nguyên, nội dung cập nhật ở lần mở bài kế tiếp và thẻ ôn đã có vẫn còn.

### Task 13 và 13b — nhập và xuất nội dung

Trang quản trị đã có xem trước JSON, CSV, XLSX và ZIP theo từng dòng, kèm mẫu từ và câu. ZIP nhận một tệp dữ liệu ở thư mục gốc, tranh trong `images/` và WAV trong `audio/`. Phần xuất JSON hỗ trợ chủ đề hoặc toàn bộ kho, với dữ liệu đang soạn hoặc đã duyệt. Chưa triển khai.

- [ ] Chạy lại build Gateway, bộ kiểm thử nhập định dạng mới và e2e admin trong phiên đọc được các thư viện đã khai báo. Cần xác minh tải mẫu, CSV BOM và Windows-1258, XLSX và ZIP trên đúng phiên bản khóa. Thử ZIP với kho tệp cục bộ đã chạy qua bằng `yauzl` 2.10.0 để kiểm tra tương thích.
- [ ] Kiểm nhận nháp khi hai quản trị viên xử lý cùng một mục trên PostgreSQL thật và kiểm kho tệp R2 thử nghiệm.
### Task 11 — tranh Fluent và tải ảnh lên

PR #157 lưu tranh Fluent hoặc ảnh tải lên với hai mô tả tiếng Việt và tiếng Anh. Gateway tự đặt trạng thái **Đã duyệt**, ghi nhật ký và đưa tranh vào quy trình phát hành gói theo unit. Thông tin nguồn và giấy phép cũ vẫn đọc được. Ảnh giao diện tại `docs/anh-soan-bai/t11/`. Kiểm size-limit đạt **57,83 kB gzip** khi mở Tin nhắn lần đầu, dưới trần **58 kB**.

- [ ] Sau khi qua size-limit, kiểm trên Gateway triển khai với dữ liệu mẫu và kho R2 thật: chọn tranh Fluent, tải ảnh JPG/PNG/WebP thật từ máy, kiểm trạng thái đã duyệt và nhật ký ngay sau khi lưu, rồi phát hành. Xác nhận `/media/fluent/<tên>`, `/media/<sha>.webp` và `/media/packs/<unit>.json` trên môi trường triển khai, và gói triển khai có `apps/gateway/data/fluent-index.json` cùng thư mục `apps/gateway/data/fluent/` (mã đọc theo đường tương đối từ `dist/`).
- [ ] Kiểm tải ảnh lên bằng tệp thật có EXIF xoay chiều, ảnh trong suốt, ảnh quá 5 MB và tệp SVG đổi đuôi; xác nhận thông báo tiếng Việt dễ hiểu trên trang quản trị.
- [ ] Trên thiết bị thật, mở bài có tranh mới tải lên sau khi phát hành và xác nhận tranh hiện đúng, không vỡ bố cục.

### Task 12 — âm thanh

Đã kiểm ngày 12/12/2026 trên worktree `codex-t12`: Gateway tự động (PGlite + kho tệp tạm) đạt thu/tải MP3→415, WAV 20 giây→422 `too_long`, không tự duyệt, hai bản cùng chữ “cá”/Bắc chỉ một khóa trong gói, phát hành sinh `/audio/packs/u1-north.json`, quay lại bản cũ trỏ lại khóa cũ và tệp cũ vẫn nghe được; admin e2e (giả lập Gateway bằng `page.route`) đạt nghe/duyệt/tải tệp WAV thật/đưa vào hàng chờ, axe 0 vi phạm; ảnh tại `docs/anh-soan-bai/t12/`.

- [x] **Kiểm lại trần “Mở Tin nhắn lần đầu” sau khi gộp Task 11 và Task 12.** Bản gộp đo **58 004 B gzip**, vượt trần 58 kB của Task 11 **4 B** và đạt với trần **58,2 kB** của Task 12. Trước khi gộp, Task 12 từng đo **57,86 kB gzip** với trần **57,8 kB**, vượt **62 B**. Bản trước Task 12 tại `e811d880` đo 57,66 kB.
- [ ] Thu âm bằng micro thật trên trình duyệt/thiết bị: bấm Thu âm/Dừng thu, kiểm quyền micro bị từ chối, bản thu WebM/MP3/M4A dài/quá 5 MB, và tự dừng ở 15 giây.
- [ ] Chạy với Gateway thật (PGlite đã seed) + kho R2 thật (mục Task 10): tải tệp nhiều định dạng, nghe bản chờ duyệt, duyệt/trả về, phát hành, mở app nghe gói mới.
- [x] Nút **Tạo âm thanh** dựng bản chờ duyệt ngay trong trang soạn. Xem Task 14.

### Task 14 — nút Tạo âm thanh trong trang soạn

Nút **Tạo âm thanh** trong ô Âm thanh của trang soạn gọi `POST /admin/v1/content/audio/synthesize`. Gateway dựng bằng `TtsProvider` và lưu bản **chờ duyệt** với nguồn “Tạo tự động”. Người bấm được ghi là người soạn nên không tự duyệt được bản của mình. Kho đầy thì báo trước, không gọi TTS. Trang hiển thị riêng các lỗi `tts_disabled`, `tts_unavailable`, `tts_quota_exhausted` và `tts_bad_output`. Vẫn có thể thu âm hoặc tải tệp.

- [x] Đã gỡ hẳn API trạm, API quản lý mã trạm, đường đưa âm thanh vào hàng chờ và `tools/tts-worker`. Migration `0023_remove_tts_stations` xóa bảng trạm, chuyển việc TTS đang chờ hoặc đang chạy thành `failed` với lỗi `tts_station_removed`, giữ kết quả đã có và hàng chờ nhập AI.

- [x] Người dùng đồng ý (13/12) bật mặc định trên máy chủ: biến riêng `CONTENT_TTS_PROVIDER` (để trống = Gemini khi có `GEMINI_API_KEY`, ngược lại tắt; `none` = tắt; `local` = VieNeu trên máy; `same` = dùng chung `TTS_PROVIDER`). TTS cho người học (`TTS_PROVIDER`) vẫn tắt mặc định. Vẫn giới hạn 20 lượt/phút.
- [x] Nguồn TTS miễn phí không cần khóa (25/12, spec `docs/superpowers/specs/2026-12-25-tts-mien-phi.md`): thêm `CONTENT_TTS_PROVIDER=local` / `TTS_PROVIDER=local` dùng **VieNeu-TTS v3 Turbo** (Apache-2.0) chạy trên máy qua `tools/tts-local/server.py`, trả WAV 24 kHz PCM16 nên **không thêm gói giải mã MP3**. `local` phải đặt rõ (29/12 bỏ mặc định tự bật, vì máy chủ chưa chạy VieNeu sẽ báo nhầm là có dịch vụ đọc); máy chủ đọc chưa chạy thì Gateway trả 502 `tts_unavailable` và trang quản trị báo rõ cách bật VieNeu hoặc thu âm/tải tệp. Đã kiểm bằng test Gateway (`tts.test.mjs`, `admin-content-audio-synthesize.test.mjs`); chưa thử thật với máy chủ VieNeu chạy nền vì máy này không bật server đó.
- [ ] Đặt `GEMINI_API_KEY` trong môi trường máy chủ thật (chưa có máy chủ). Gemini có thể tính tiền nếu dùng gói trả phí.
- [ ] Thử thật: script `apps/gateway/scripts/content-ai-smoke.mjs`, chạy trên CI bằng job `content-ai-real` khi PR gắn nhãn `thu-that` và repo có secret `GEMINI_API_KEY`. **Chưa chạy được vì repo chưa có secret này** (13/12). Người dùng chọn (14/12) **để thử thật sau**, gộp PR 165 trước; khi có secret thì gắn nhãn `thu-that` cho một PR bất kỳ để chạy.
- [ ] Sau khi bật: bấm Tạo âm thanh với một từ, một câu, giọng Bắc/Nam/Trung; nghe chất lượng, kiểm cờ “Cần người nghe” với tiếng đơn và miền Trung, rồi duyệt bằng tài khoản khác và phát hành.
- [x] Trang quản trị chờ riêng lệnh **Tạo âm thanh** tối đa 150 giây: Gateway cho nguồn tương thích OpenAI tối đa 120 giây (Gemini mặc định 60 giây), thêm 30 giây để lưu và trả kết quả. Nút bị khóa trong lúc chờ để tránh bấm lặp.
- [x] Giới hạn 20 lượt/phút tính theo người soạn (`routes/admin/contentAudio.ts`, có test).

### Task 15 — nhập Word, PDF, văn bản qua AI

Đã xong mã và test với LLM giả: trang Nhập hàng loạt nhận `.docx/.pdf/.txt` và ô **Hoặc dán văn bản**; Gateway trích chữ (mammoth/unpdf), chia đoạn 50 000 ký tự (tối đa 6 đoạn), gọi LLM theo prompt `content-import-v1`, kiểm đề xuất bằng schema rồi đưa vào bước xem trước như Task 13 (nguồn `import:ai`, luôn là nháp). Cờ `CONTENT_AI_IMPORT_ENABLED` để trống thì **bật khi có nguồn LLM thật** (`LLM_CHAIN` hoặc `GEMINI_API_KEY`, theo người dùng chọn 13/12); `false` thì tắt, trả 503 `ai_import_disabled` và trang báo rõ.

- [x] Người dùng đồng ý bật mặc định trên máy chủ (13/12). Thử thật dùng chung job `content-ai-real` ở Task 14, chưa chạy được vì repo chưa có secret `GEMINI_API_KEY`.
- [x] Nhập AI dùng **chuỗi LLM riêng**: cùng nguồn `LLM_CHAIN` nhưng ngắt mạch riêng và thời gian chờ riêng `CONTENT_AI_IMPORT_TIMEOUT_MS` (mặc định 90 giây mỗi đoạn), nên tài liệu dài không làm người học thấy “Cu Tít đang bận”. Khi mọi nguồn trả JSON sai khuôn, trang báo “AI trả kết quả không đúng mẫu” chứ không báo “AI bận”. Mã tạm `ref` của các đoạn sau được gắn số đoạn (`p2:...`) để không nối nhầm giữa các đoạn.
- [ ] Thử với tài liệu thật (giáo trình Word, PDF có chữ, đoạn dán dài) và xem 90 giây có đủ không.
- [x] Nhập AI giới hạn theo người soạn trong 24 giờ (`CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY`, `routes/admin/contentImport.ts`).
- [ ] PDF chụp ảnh (scan) chưa đọc được, trang báo “Không tìm thấy chữ trong tài liệu”.

### Task 16 — kiểm cuối (2026-12-13, PR #165)

- [x] Build, test, ranh giới, e2e quản trị và host-shell xanh trên CI; `/security-review` không thấy lỗ hổng mới.
- [ ] Thử trên emulator (skill `thu-tren-emulator`): cần máy của nhóm, cloud không chạy được.
- [ ] `kien-truc` xem lại DB, auth, kho tệp; báo cáo giai đoạn theo mẫu `AGENTS.md`.

### Gợi ý
- Nếu mục tiêu chính là buổi chấm: **A, B, C xong là đủ để vòng "soạn → phát hành → app tự cập nhật" chạy được** (soạn qua API/seed). D thêm giao diện, E–H là phần mở rộng; không làm cũng không hỏng gì đã có.
- Phần cần thiết bị/tài khoản (R2, thu âm, trạm TTS, emulator) để cuối theo quy tắc.
- Mỗi task xong ghi một dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` mục 3.

## 5. Thứ tự gộp và triển khai thật (khi tới cuối)

1. Nếu còn PR chồng lên #115, kiểm tra đáy nhánh trước khi gộp vào `main`.
2. Sửa và thử hai việc ở mục 3 trên máy ảo Azure thật, rồi mới gộp #119.
3. **Triển khai Gateway kèm migration `0013_content_authoring` và `0014_push_call_actions` trước khi phát APK có #151.** Kiểm `/healthz` sau khi Gateway lên.
4. Phát APK có #151 sau khi Gateway đã lên và chạy xong cả hai migration.
5. iOS/TestFlight sau cùng, chỉ khi có Mac và tài khoản Apple.

## 6. Bật Chăm chỉ và Chuỗi cùng bạn (PR #212, #229)

Chủ dự án chốt ngày 18/12/2026: **giữ tắt** tới khi Gateway đã lên Azure và thử được giọng thật trên máy thật; đạt thì bật. Hai tính năng dùng chung một công tắc nên bật hoặc tắt cùng lúc.

Cách bật trong bản thử, sau khi xong mục 3:
- [ ] Chạy đủ migration tới `0024` trên nhánh Neon thử, có sao lưu trước.
- [ ] Gateway: đặt `CHAT_ENABLED=true` và `DILIGENCE_ENABLED=true`, khởi động lại, kiểm `/healthz`.
- [ ] App: đặt `VITE_CHAT_ENABLED=true`, `VITE_DILIGENCE_ENABLED=true` và `VITE_GATEWAY_URL` trỏ tới Gateway thử, rồi **build lại** (cờ của app được nhúng lúc build).

Thử bằng 2 điện thoại thật, 2 tài khoản đã kết bạn, giọng người thật:
- [ ] Chưa bật chia sẻ, hoặc chưa đồng ý gửi giọng nói: app không gửi bản ghi luyện thanh.
- [ ] Bật chia sẻ và đồng ý: làm bài có luyện thanh và bài nói, so điểm máy chấm với tai người nghe ở giọng Bắc, Trung, Nam. Ghi lại câu chấm sai.
- [ ] Bảng Chăm chỉ của hai máy khớp nhau; nộp lại cùng một bài không cộng điểm hai lần.
- [ ] Mời, nhận, giữ và dừng Chuỗi cùng bạn; thử qua nửa đêm.
- [ ] Mất mạng giữa bài: vẫn học tiếp được.
- [ ] Rút đồng ý gửi giọng nói rồi "Ngừng chia sẻ": không gửi thêm bản ghi, tên biến khỏi bảng của bạn kia.
- [ ] Không thấy tệp âm thanh luyện thanh nào trên đĩa hay trong log của Gateway.
- [ ] Đạt hết thì bật ở Gateway và bản app phát hành. Không đạt thì tắt `DILIGENCE_ENABLED`: người đã chia sẻ vẫn rút được.
