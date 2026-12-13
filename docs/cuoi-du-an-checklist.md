# Checklist cuối dự án: việc để dành, ghi 09/12/2026

Quy tắc của chủ dự án: việc cần **máy thật, tài khoản (Azure, Cloudflare, Neon, Apple) hoặc triển khai thật** để dành cho cuối cùng. Tệp này gom lại để sau này biết còn gì và làm theo thứ tự nào. Không mục nào ở đây đã được triển khai hay thử trên máy thật.

Trạng thái PR (09/12/2026): tất cả là bản nháp, chưa gộp vào `main`. #124, #132, #134 chồng lên nhánh #115 (`claude/project-thread-fwbmg5`); #119 đáy là `main`.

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

## 2. Thông báo cuộc gọi Android cho APK cũ (PR #132)

**Chưa triển khai.** Chỉ mới có code và test trong PR.

- Mục 1 và 2 của PR #92 (nonce cho intent Từ chối, `call_end` thu thông báo) đã nằm sẵn trong #115, #132 không đổi gì.
- Mục 3: app mới gửi `callActions: true` khi đăng ký token; Gateway lưu `push_tokens.call_actions` (mặc định `false`). Token chưa có cờ (APK cũ) nhận tin FCM kèm khối `notification` (không nút, chạm là mở app) và không nhận `call_end`. Máy mới vẫn nhận tin chỉ-dữ-liệu.

Làm khi cuối dự án, theo thứ tự:
- [ ] **Triển khai Gateway trước, rồi mới phát APK mới**: `PushTokenSchema` là strict, Gateway cũ từ chối trường `callActions` (APK mới sẽ không đăng ký được push).
- [ ] Migration trong PR là **`0014_push_call_actions`** (thân PR ghi nhầm là 0013). Chạy trên Neon thật (có sao lưu/nhánh trước). Xem mục 5 về xung đột số migration với #134.
- [ ] Chạy toàn bộ bộ test gateway (lần trước quá thời gian nên chưa chạy).
- [ ] Thử trên emulator/máy thật (skill `thu-tren-emulator`): APK cũ + Gateway mới có thấy cuộc gọi đến; APK mới có nút Nhận/Từ chối; người gọi dập máy thì APK mới thu thông báo.
- [ ] Hạn chế đã biết, chấp nhận: thông báo của APK cũ không tự thu khi người gọi dập máy. `appBuild` không phân biệt APK cũ/mới (vẫn 1.0.0) nên mới cần cờ rõ ràng.

## 3. Gateway Azure + Cloudflare Tunnel (PR #119)

Kế hoạch: `docs/superpowers/plans/2026-12-04-gateway-azure.md`. Runbook: `deploy/azure/README.md` (trong #119).

Đã có: `deploy/azure/*`, `pack-release.mjs`, workflow `gateway-release.yml`, test tĩnh; `update.sh` thử cục bộ 5 ca.

PR #162 (nháp, nhắm vào nhánh của #119, 13/12/2026) sửa 2 lỗi bảo mật: sinh khóa bằng `sudo /opt/becutit/gen-secrets.sh` (khóa không lọt vào log của sudo), `/opt/becutit` chỉ root ghi (user `becutit` không thay được `update.sh`). Đã kiểm trong container: `azure-deploy.test.mjs` 8/8, `strace`, `update.sh` 5 ca chạy root. Chi tiết: dòng `AZURE-BAO-MAT` trong nhật ký.

Còn lại:
- [ ] **Task 1 chưa làm: cho Neon ngủ được.** Quét cuộc gọi mỗi 5 giây giữ Neon thức, có thể vượt hạn mức 100 CU-giờ/tháng. Làm bằng `sua-nho`, `kien-truc` rà (đụng DB). Việc code này **không cần tài khoản**, nên nên làm sớm.
- [ ] Rà `kien-truc` (bảo mật máy chủ) và `kiem-truoc-khi-gop` trước khi gộp.
- [ ] Chưa kiểm: `bootstrap.sh` + service trên Ubuntu 24.04 thật; workflow trên GitHub.
- [ ] Gộp #162 vào nhánh #119 (sau khi rà). Trên máy ảo thật: chạy `bootstrap.sh` (cả lần chạy lại trên máy đã cài bản cũ), kiểm `stat -c '%U %a' /opt/becutit /opt/becutit/releases` ra `root 755`; chạy `sudo /opt/becutit/gen-secrets.sh`, rồi kiểm khóa không có trong log (lệnh dưới không đưa khóa lên dòng lệnh): `sudo bash -c 'k=$(grep ^JWT_SECRET= /etc/becutit/gateway.env | cut -d= -f2); grep -cFf <(printf "%s\n" "$k") /var/log/auth.log'` phải ra `0`.
- [ ] Còn ngoài phạm vi #162: `/etc/becutit` và `gateway.env` vẫn thuộc `becutit` (systemd đọc bằng root, nên có thể đổi sang `root`; tệp FCM cần nhóm `becutit` đọc được). Cần `kien-truc` quyết.
- [ ] **[Người dùng] bước tài khoản:** máy ảo Azure for Students, tên miền, Cloudflare Tunnel, Neon (nhánh `thu-ha-tang`). Chi tiết từng bước trong `deploy/azure/README.md`. Claude không đăng nhập hộ.
- [ ] Triển khai thật **một lần**, sau khi Dự án 4 Task 15–19 đã gộp. Trước đó chỉ chạy bản thử với `api-thu.<tên miền>` trên nhánh Neon `thu-ha-tang`.
- [ ] Khi triển khai thử: `HOST=127.0.0.1` + tường lửa chỉ mở 22 (trustProxy), `req.ip` sau tunnel, cổng 465 Gmail bị Azure chặn, Neon thật sự ngủ sau 48 giờ (Review Focus trong kế hoạch).
- [ ] Thêm `capacitor://localhost` vào `CORS_ORIGIN` nếu thử iOS.
- [ ] Gateway phải lên **trước** APK có #132 (xem mục 2). Migration #132 và #134 chạy lúc Gateway khởi động/triển khai.

## 4. Quản trị soạn bài: kế hoạch hoàn thành Task 5–16 (PR #134)

Kế hoạch gốc: `docs/superpowers/plans/2026-12-03-quan-tri-soan-bai.md` (có các bước TDD chi tiết cho từng task). Đã xong Task 1–4 (contract, nguồn nội dung đổi được, kho nội dung, phát hành + manifest). Gateway đã phát hành được, nhưng app **chưa** tải gói (cần Task 6).

### Rào cản phải biết trước khi làm
1. **Ngân sách gói đầu host-shell còn ~80 B** (67.42/67.5 kB). Mọi mã Task 6 phải nằm trong chunk lười; `main.tsx` chỉ được thêm vài dòng (`setRuntimeAppBuild`, một `import()` động). Nếu vượt thì phải xin chủ dự án nới ngưỡng, không tự nới.
2. **Xung đột với restyle Quản trị (#121, nằm trên #116, không nằm trên #115).** Task 8–9 sửa `apps/admin`. Đừng làm Task 8–9 trước khi #121 vào cùng dòng nhánh với #134; nếu làm trước sẽ xung đột và phải viết lại giao diện. Task 5–7 không đụng `apps/admin` nên làm trước được.
3. **Số migration:** #134 dùng `0013_content_authoring` (idx 13), #132 dùng `0014_push_call_actions` (idx 14). Tên không trùng nhưng `_journal.json` của hai nhánh sửa cùng chỗ nên sẽ xung đột khi gộp cái thứ hai. Cách xử lý: gộp #134 trước #132 (hoặc ngược lại) rồi rebase cái còn lại, giữ **cả hai** mục journal theo thứ tự idx 13, 14. Không đổi tên migration đã phát hành. Task 7+ cần migration mới thì dùng `0015` trở đi, kiểm lại journal lúc đó.
4. Bảng mới có FK tới `users` phải thêm vào `USER_TABLE_RULES` ở `apps/gateway/src/services/auth/merge.ts`.
5. Unit `u0a` (Nhập môn) và chữ/vần/âm tiết/tranh/hội thoại của nó đang `reviewed:false` nên không vào bản phát hành 1. Duyệt (Task 7–8) rồi phát hành lại.
6. Khi Task 7 sửa `requireAdmin` (nhận mảng vai trò) cần `kien-truc` rà quyền.

### Thứ tự đề nghị
| Bước | Task | Cần gì | Chạm giao diện? | Ghi chú |
|---|---|---|---|---|
| A | 5 Ảnh chụp bản phát hành làm bản mang sẵn | Gateway dev đã seed | Không | Làm đầu. Diff ngoài thứ tự khóa nghĩa là Task 3/4 sai. |
| B | 6 Đồng bộ ở app | Task 5 | Không thấy được | Rủi ro ngân sách 80 B. Soi kỹ điểm 2 và 3 trong "Điểm cần soi" của kế hoạch (đang giữa bài, thẻ SM-2 của từ ngừng dùng). Thử emulator để cuối. |
| C | 7 API soạn và duyệt | Task 4 | Không | AuditLog `content.*`; `kien-truc` rà quyền. |
| D | 8–9 Trang Nội dung, Unit và bài, Phát hành | Task 7 và **#121 đã vào cùng dòng** | Có (chủ dự án xem ảnh trước/sau) | Chờ #121. |
| E | 10 BlobStore + R2 | Task 4 | Không | Code làm được; chạy R2 thật cần tài khoản Cloudflare: để cuối. |
| F | 11 Tranh, 12 Âm thanh | Task 10 | Có (trình sửa) | 12 thu âm cần micro thật. |
| G | 13 Nhập tệp (+13b xuất JSON) | Task 7 | Có | Đủ độc lập, có thể làm song song với E nếu đủ chỗ. |
| H | 14 Trạm TTS, 15 Nhập bằng AI | Task 10, 12 | Ít | 14 chạy trên máy cá nhân (VieNeu-TTS), 15 cần khóa LLM; để cuối. |
| I | 16 Kiểm cuối | Tất cả | | `/security-review`, `kien-truc`, `kiem-truoc-khi-gop`, emulator, báo cáo giai đoạn. |

### Gợi ý
- Nếu mục tiêu chính là buổi chấm: **A, B, C xong là đủ để vòng "soạn → phát hành → app tự cập nhật" chạy được** (soạn qua API/seed). D thêm giao diện, E–H là phần mở rộng; không làm cũng không hỏng gì đã có.
- A–C làm được trong một nhánh liền (không chạm giao diện, rủi ro thấp, không cần thiết bị). D chờ #121. Phần cần thiết bị/tài khoản (R2, thu âm, trạm TTS, emulator) để cuối theo quy tắc.
- Mỗi task xong ghi một dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` mục 3.

## 5. Thứ tự gộp và triển khai thật (khi tới cuối)

1. Gộp #115 vào `main` (kéo theo #124, #125, #132, #134, … nếu chúng vẫn nằm trên #115, đổi đáy về `main`).
2. Giải xung đột `_journal.json` giữa #132 và #134 (mục 4.3).
3. Triển khai Gateway (#119 + migration 0013, 0014), kiểm `/healthz`.
4. Phát APK có #132 sau khi Gateway đã lên.
5. iOS/TestFlight sau cùng, chỉ khi có Mac và tài khoản Apple.
