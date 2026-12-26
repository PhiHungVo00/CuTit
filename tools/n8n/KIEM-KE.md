# Kiểm kê việc lặp lại cho n8n

Phương án đang cân nhắc là chạy n8n bằng Docker trên máy Windows cá nhân. Lịch chỉ chạy khi máy bật và container đang chạy. Lệnh trong container chạy bên trong container và không trực tiếp chạy được lệnh trên Windows.

| Việc | Đang làm bằng gì (tên tệp thật) | Xếp loại | Lý do 1 dòng |
| --- | --- | --- | --- |
| Build, test, kiểm ranh giới MFE, ngân sách bundle và hiệu năng | `.github/workflows/ci.yml` | giữ GitHub Actions | CI gắn với PR và lần đẩy lên `main`, tự tổng hợp kết quả để rà trước khi gộp. |
| E2E app học và quản trị, kiểm Gateway bằng PostgreSQL thật, dựng APK debug | `.github/workflows/ci.yml` | giữ GitHub Actions | Runner dựng môi trường kiểm và lưu ảnh, trace hoặc APK để xem lại. |
| Thử tính năng khi bật cờ | `.github/workflows/daily-quest-smoke.yml`, `.github/workflows/diligence-smoke.yml`, `.github/workflows/verified-xp-smoke.yml` | giữ GitHub Actions | Chạy theo tệp thay đổi trong PR và lưu bằng chứng của từng lần thử. |
| Build và kiểm iOS trên máy giả lập | `.github/workflows/ios.yml` | giữ GitHub Actions | Cần runner macOS có Xcode. |
| Nhắc các PR sửa trùng tệp | `.github/workflows/nhac-trung-tep.yml`, `tools/pr-overlap/main.mjs` | giữ GitHub Actions | Nhắc ngay theo sự kiện PR, kể cả khi máy cá nhân tắt. |
| Canh sập web, Gateway và đường kiểm DB | `.github/workflows/canh-sap.yml` | giữ GitHub Actions | Đã kiểm theo lịch mỗi 30 phút và báo khi lượt chạy lỗi. |
| Lên phiên bản, dựng web và APK, ký rồi đăng Cloudflare Pages | `.github/workflows/phat-hanh.yml`, `apps/host-shell/scripts/apk-manifest.mjs` | giữ GitHub Actions | Luồng nối với CI trên `main`, quản lý quyền ký và kiểm lại bản đã đăng. |
| Kiểm ai đang giữ việc trước khi sửa | `AGENTS.md`, `tools/ai-dang-giu/main.mjs` | để nguyên | Lệnh dò cả GitHub lẫn thay đổi chưa commit trong các worktree trên chính máy đang làm. |
| Rà danh sách issue và PR đang mở | `docs/QUY-TRINH-NHOM.md`, `tools/ai-dang-giu/main.mjs` (phần đọc GitHub) | hợp n8n | Bản tổng hợp chỉ đọc từ API công khai giúp chủ dự án xem việc đang mở ở một chỗ. |
| Rà kết quả phát hành và phiên bản đang tải công khai | `docs/van-hanh/TU-DONG-PHAT-HANH.md`, `.github/workflows/phat-hanh.yml` | hợp n8n | Có thể gom kết quả chạy và số phiên bản thành bản tin chỉ đọc, bên cạnh bước kiểm sẵn có trong workflow. |
| Đồng bộ thông tin cập nhật APK về Gateway | `tools/van-hanh/becutit-phien-ban.timer`, `tools/van-hanh/becutit-phien-ban.service`, `tools/van-hanh/dong-bo-phien-ban.mjs` | để nguyên | Lịch 5 phút ghi trạng thái ngay trên máy chủ Gateway và có kiểm tra chống lùi phiên bản. |
| Sao lưu DB và kho tệp, diễn tập khôi phục | `deploy/azure/becutit-backup.timer`, `deploy/azure/becutit-backup.service`, `apps/gateway/src/scripts/backup-azure.ts`, `apps/gateway/scripts/restore-smoke.mjs`, `docs/van-hanh/BACKUP.md` | để nguyên | Lịch sao lưu nằm trên máy chủ, còn diễn tập cần môi trường đích tạm và bước đối chiếu dữ liệu. |
| Dọn dữ liệu chat, góp ý và bản xem trước gói nhập | `apps/gateway/src/jobs/chatCleanup.ts`, `apps/gateway/src/jobs/feedbackPurge.ts`, `apps/gateway/src/jobs/contentJobs.ts` | để nguyên | Các tác vụ chạy trong Gateway với quyền truy cập kho tệp và DB của ứng dụng. |
| Theo dõi lỗi và hạn mức AI, thử nhà cung cấp | `docs/van-hanh/THEO-DOI-LOI-HAN-MUC.md`, `apps/gateway/src/scripts/monitoring-test.ts`, `apps/gateway/scripts/ai-chain-smoke.mjs`, `.github/workflows/ci.yml` | để nguyên | Giữ cảnh báo ở Sentry và Gateway, thử AI thật theo nhu cầu vì cần thông tin xác thực và dùng hạn mức. |
| Đối chiếu mức dùng TURN hằng tuần | `docs/van-hanh/TURN-THIET-LAP.md` | để nguyên | Bước đọc số liệu đòi tài khoản Cloudflare và quyền xem số liệu Gateway. |
| Kiểm APK trên thiết bị thật và rà trước phát hành | `apps/host-shell/scripts/build-apk.ps1`, `docs/van-hanh/KY-APK.md`, `docs/van-hanh/CHECKLIST-PHAT-HANH.md`, `docs/kiem-thu/BROWSERSTACK-POLYPANE.md` | để nguyên | Cần môi trường Android, thiết bị hoặc tài khoản thử và người xác nhận kết quả. |
| Kiểm nội dung Nhập môn, chụp ảnh QA và slide | `tools/intro-qa/rehearse.mjs`, `apps/host-shell/scripts/intro-approved.mjs`, `tools/chup-slide/chup-anh.spec.ts`, `tools/chup-slide/chup-huy-hieu.spec.ts` | để nguyên | Chạy theo đợt trên bản dựng thử, cần trình duyệt và bộ âm thanh đã duyệt cho QA Nhập môn. |
| Chốt bản nội dung đi kèm app, dựng và kiểm gói ảnh | `tools/content/snapshot.mjs`, `tools/media/build-media-packs.mjs`, `tools/media/build-chibi-faces.mjs`, `tools/media/check-chibi-faces.mjs` | để nguyên | Phụ thuộc vào nguồn nội dung và ảnh của lần cập nhật, có bước ghi tệp cần xem lại. |
| Tạo âm mẫu cục bộ và sinh báo cáo TDD theo đợt | `tools/tts-local/server.py`, `tools/tai-lieu-tdd/README.md` | để nguyên | TTS cần môi trường cục bộ, còn bộ sinh TDD cũ có thể ghi đè tài liệu. |

## Hai workflow n8n nên thử trước nếu chốt dùng Docker

1. **Bản tổng hợp việc đang mở.** Theo lịch, đọc API GitHub công khai của `PhiHungVo00/CuTit` và gom issue, PR nháp, PR chờ rà thành một bản tổng hợp xem trong n8n. Không cần khóa hay tài khoản dịch vụ ngoài.
2. **Bản tổng hợp phát hành.** Đọc kết quả các lượt chạy `phat-hanh.yml` trên `main` qua API GitHub công khai, đọc phiên bản đang đăng tại `https://becutit.me/apk/app-versions.json` và hiển thị cùng liên kết lượt chạy trong n8n. Không cần khóa hay tài khoản dịch vụ ngoài.
