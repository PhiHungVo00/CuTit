# Chuyển bước chụp màn hình app lên máy ảo (`chup-anh`)

Ngày: 25/12/2026
Mục tiêu: đưa khâu chụp ảnh giao diện app để chủ dự án duyệt (trước đây chạy trên máy cá nhân theo `.claude/skills/chup-man-hinh-app/SKILL.md`) lên máy ảo miễn phí, không nhập thẻ, an toàn cho repo công khai.

## 1. So sánh các giải pháp cloud/VM miễn phí

| Giải pháp | Gói miễn phí (repo công khai) | Yêu cầu thẻ | Lưu artifact | Điểm mạnh / hạn chế với repo này |
|---|---|---|---|---|
| **GitHub Actions (`ubuntu-latest` chuẩn)** | Miễn phí, không giới hạn phút trên standard runner cho repo công khai | Không | Miễn phí cho repo công khai, lưu 1–90 ngày (mặc định 90; workflow đặt 14 ngày) | Tích hợp sẵn với repo, có `workflow_dispatch` + `pull_request` lọc đường dẫn, `permissions: contents: read`, sẵn Google Chrome trên runner, dùng lại mẫu `ci.yml` đang chạy xanh |
| **CircleCI (Free / Open Source)** | Tới 400.000 credit/tháng cho Linux/Docker/Arm (30.000 cho macOS/Windows) trên dự án mã nguồn mở công khai | Không cần khi đăng ký gói Free | Mặc định 30 ngày (tối đa 3 GB/tệp); phần lưu trữ/mạng vượt hạn mức miễn phí (1 GB mạng, 2 GB-tháng) trừ vào credit | Phải nối thêm nền tảng CI ngoài GitHub, không có nút `workflow_dispatch` ngay trên GitHub Actions, phải quản lý thêm cấu hình `.circleci/config.yml` và xem ảnh ở UI khác |
| **GitLab CI/CD (Free)** | 400 compute minute/tháng cho shared runner | Có thể yêu cầu xác minh thẻ tín dụng/ghi nợ (tạm giữ $1 để chống lạm dụng) khi dùng shared runner | Có hỗ trợ artifact | Vi phạm yêu cầu **không nhập thẻ** nếu dùng shared runner; repo đang ở GitHub nên còn phải đồng bộ/mirror sang GitLab |
| **Codeberg Actions / Woodpecker CI** | Miễn phí cho mã nguồn mở | Không | Phụ thuộc runner/hệ thống | Hosted runner trên Codeberg bị giới hạn/cần xin quyền; chủ yếu yêu cầu tự cấp runner ("bring your own runner") nên không giải quyết được việc bỏ máy cá nhân nếu không thuê/dựng máy chủ khác |

### Nguồn tài liệu đã tra cứu

- GitHub Actions billing (public repositories, standard runners, artifact storage): https://docs.github.com/en/billing (tra cứu các mục *Billing for GitHub Actions* và *Security hardening for GitHub Actions* tại https://docs.github.com/)
- GitLab Identity Verification & Compute Minutes:
  - https://docs.gitlab.com/ee/security/identity_verification.html
  - https://docs.gitlab.com/ee/ci/pipelines/compute_minutes.html
- CircleCI Open Source / Free plan & Artifacts:
  - https://circleci.com/pricing
  - https://circleci.com/docs
- Codeberg / Woodpecker CI:
  - https://docs.codeberg.org/
  - https://woodpecker-ci.org/docs/intro
- Playwright CI & giấy phép Apache-2.0:
  - https://playwright.dev/docs/ci
  - https://github.com/microsoft/playwright (Apache-2.0)

## 2. Lựa chọn

Chọn **GitHub Actions (`ubuntu-latest` chuẩn)** vì:
- Miễn phí thật cho repo công khai, **không cần nhập thẻ**, không tạo thêm tài khoản hay dịch vụ ngoài.
- Chạy ngay trong repo này, cùng cách cài `pnpm`/`node` với `.github/workflows/ci.yml` (`pnpm/action-setup@v4` + `actions/setup-node@v4` với `pnpm 12.9.1`, `Node 24`), có sẵn Google Chrome nên không tốn thời gian tải trình duyệt Playwright.
- Hỗ trợ sẵn `workflow_dispatch` (nhận `routes`, `language`) và `pull_request` lọc đúng đường dẫn tệp mới.
- Hỗ trợ `permissions: contents: read` và truyền toàn bộ input qua `env:` (không nội suy `${{ ... }}` vào `run:`).

## 3. Tệp đã tạo

- `.github/workflows/chup-man-hinh.yml`:
  - Trigger: `workflow_dispatch` (inputs `routes`, `language` = `vi|en`) và `pull_request` lọc đúng `.github/workflows/chup-man-hinh.yml` và `tools/may-ao/chup-man-hinh.mjs`.
  - Quyền tối thiểu: `permissions: contents: read`.
  - Build `host-shell` và `gateway` bằng `turbo` với `--env-mode=loose` để `VITE_GATEWAY_URL=http://localhost:4024` đi xuyên vào build (vì `turbo.json` chạy chế độ env nghiêm ngặt).
  - Truyền `SHOT_ROUTES`, `SHOT_LANG`, `SHOT_OUT_DIR` qua `env:`.
  - Upload artifact `anh-chup-man-hinh` (giữ 14 ngày, `if-no-files-found: error`).
- `tools/may-ao/chup-man-hinh.mjs`:
  - Kiểm tra chặt đầu vào (`SHOT_LANG` chỉ `vi`/`en`; mỗi route phải bắt đầu bằng một dấu `/`, cùng origin, tối đa 30 route, không ký tự điều khiển).
  - Chạy Gateway tạm với `PGLITE_DIR=memory://`, `GEMINI_API_KEY=''`, `BECUTIT_ENV_FILE` trỏ tệp không tồn tại, thư mục `blobs`/`tts-audio`/`media` và `app-versions.json` tạm, tắt mail/push/turn/admin, không Sentry.
  - Làm nóng bằng một request `POST /v1/auth/guest` và hủy ngay body (không đọc, không in token hoặc mã khôi phục); kèm hàm `redact()` phòng ngừa trong log lỗi.
  - Chạy `vite preview` của `apps/host-shell` (giữ đúng CSP trong `dist/_headers`).
  - Chụp theme sáng (`colorScheme: 'light'`, `becutit.device.theme='light'`, tắt màn chào/tour/bong bóng giới thiệu) ở 3 cỡ: `pixel-7` (412×915), `phone-320` (320×640), `desktop` (1440×900 — đủ 3 cột theo `global.css`).
  - Xuất `manifest.json` và bảng tóm tắt vào `$GITHUB_STEP_SUMMARY` (kèm cờ phát hiện tràn ngang và thiếu `h1`).

## 4. Những gì CHƯA kiểm chứng

Vì máy cá nhân đang quá tải và phiên này không được chạy lệnh, cài gói, build, test, commit hay push:
- **Chưa chạy thử workflow trên GitHub Actions** (cần tạo PR chạm 2 tệp mới hoặc chạy `workflow_dispatch` sau khi gộp để kiểm tra thật).
- **Chưa chạy `tools/may-ao/chup-man-hinh.mjs`** để xác nhận thời gian khởi động Gateway PGlite, `vite preview`, cách `@playwright/test` load qua `createRequire`, đường dẫn `vite/bin/vite.js` với pnpm strict, và ảnh xuất ra ở cả `vi` và `en`.
- **Chưa đọc được nội dung `tools/chup-slide/`** (không có công cụ liệt kê thư mục và các tên tệp phỏng đoán không tồn tại ở worktree này); kịch bản mới dựa trên `.claude/skills/chup-man-hinh-app/SKILL.md` và các tệp `apps/host-shell/e2e/*` đã đọc được.
- **Chưa kiểm tra cài `pnpm 12.9.1` bằng corepack** trên Node 24 trong runner: workflow dùng `pnpm/action-setup@v4` giống hệt `.github/workflows/ci.yml` đang có trong repo.
- **Màn có cuộn riêng (`.shell.has-tabs`)**: `fullPage: true` chỉ chụp phần khung nhìn thấy của `.shell-main` (giống `apps/host-shell/e2e/anh-duyet.spec.ts`), chưa thử cuộn từng phần.
- **Chưa kiểm tra các đường dẫn cụ thể ngoài mặc định** (ví dụ route cần trạng thái đăng nhập, bài học đang làm dở, hoặc route cần cờ `VITE_CHAT_ENABLED`).
