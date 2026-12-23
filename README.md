# 🌟 Học Tiếng Việt Cùng Bé Cu Tít (Agentic Vietnamese Learning)
> **Đồ án môn học:** Chuyên đề Mobile and Pervasive Computing (SE405.R11)  
> **Trường:** Đại học Công nghệ Thông tin – ĐHQG-HCM (UIT)

---

## 🏛️ 1. Cấu Trúc Monorepo

Tổ chức theo **Turborepo + PNPM Workspaces**: 12 ứng dụng trong `apps/` (app chính, Gateway, trang quản trị, trang giới thiệu và 8 gói màn hình `mfe-*`) cùng 10 thư viện trong `packages/`. Các `mfe-*` được **ghép vào app chính lúc build**.

```text
.
├── AGENTS.md                 # luật cho AI agent và lập trình viên
├── README.md                 # giới thiệu, sơ đồ này, cách chạy
├── apps/
│   ├── host-shell/           # app chính: khung, thanh tab, PWA, Capacitor Android, ghép MFE lúc build
│   ├── gateway/              # backend Fastify: AI (STT/TTS/LLM/Vision), tài khoản, đồng bộ, chat, gọi
│   ├── admin/                # trang quản trị (góp ý, báo cáo chat, nhật ký)
│   ├── landing/              # trang giới thiệu + tải APK
│   ├── mfe-path/             # lộ trình học, bài học, ôn tập, kiểm tra vượt cấp
│   ├── mfe-conversation/     # trò chuyện với Cu Tít, nhập vai
│   ├── mfe-practice/         # luyện tập thích ứng, ghép câu
│   ├── mfe-learner/          # hồ sơ, tiến độ, xếp lớp, cài đặt, tài khoản, góp ý
│   ├── mfe-speech-lab/       # biểu đồ thanh điệu, phương ngữ, phòng tập thanh
│   ├── mfe-vision/           # camera nhận diện vật
│   ├── mfe-knowledge/        # ma trận xưng hô, cẩm nang văn hóa
│   └── mfe-social/           # chat, nhóm, gọi thoại/video với bạn bè
├── packages/
│   ├── contracts/            # hợp đồng Zod + lược đồ Drizzle (nguồn sự thật API và DB)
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
│   ├── tai-lieu-tdd/         # dựng và kiểm báo cáo TDD, sơ đồ
│   └── chup-slide/           # Playwright chụp ảnh cho slide tính năng
└── docs/                     # tài liệu; xem docs/README.md
    ├── bao-cao/              # TDD docx, đề bài pdf, sơ đồ kiến trúc, mô phỏng html
    └── bang-chung/           # ảnh chụp kiểm thử theo đợt
```

---

## 👥 2. Phân Công Thành Viên & Màn Hình Phụ Trách

> Bảng dưới là **phân công ban đầu theo TDD** (5 vai M1–M5). Nhóm hiện có 4 người.

| Thành viên | Vai trò chính | Màn hình MVP phụ trách |
| :--- | :--- | :--- |
| **M1** | Tech Lead & Core Backend | M1 (Chat SSE), M4 (Vision Backend), M7 (Roleplay), M12 (AI Preferences) |
| **M2** | Backend AI & Knowledge Content | M3 (Xưng hô), M5 (Drill Gen), M6 (Phương ngữ), M8 (Câu ghép), M10 (Văn hóa) |
| **M3** | Frontend Lead (Shell & Voice) | M1 (Chat Canvas), Host Shell, ghép MFE lúc build, SSE Streaming, UI Blocks |
| **M4** | Frontend Logic (Practice & Learner)| M5 (Adaptive Drill), M8 (Sentence Builder), M9 (Dashboard), M11 (Onboarding) |
| **M5** | DSP Audio & Visual FX | M2 (Pitch Visualizer F0/DTW), M4 (AR Camera), M6 (Dialect Audio Player) |

---

## 🚀 3. Hướng Dẫn Bắt Đầu Nhanh (Quick Start)

### Điều kiện tiên quyết:
- **Node.js 24** và **pnpm 12.9.1** qua Corepack như CI. Node 20 không đủ cho toàn bộ dự án (`unpdf` cần Node 22 trở lên, Lighthouse cần từ 22.19).
- Chỉ khi dựng APK: **JDK 21**, Android SDK Platform **35**, Build Tools và Platform Tools (`adb`). Trên Windows, script dùng PowerShell 7 (`pwsh`), tìm Microsoft OpenJDK 21 và SDK trong `%LOCALAPPDATA%\Android\Sdk`. Nếu cài chỗ khác, đặt `ANDROID_HOME` và truyền `-JavaHome` cho script.

### Cài đặt và chạy:
```bash
# 1. Cài đặt các gói phụ thuộc
corepack pnpm install --frozen-lockfile

# 2. Build app học, Gateway và các gói phụ thuộc
corepack pnpm exec turbo run build --filter=@vietlearning/host-shell... --filter=@vietlearning/gateway...

# 3. Khởi chạy app học và Gateway (Dev Mode)
corepack pnpm --parallel --filter @vietlearning/host-shell --filter @vietlearning/gateway dev
```

Mở app tại `http://localhost:3000`. Kiểm Gateway tại `http://localhost:4000/healthz`.

Khóa nhà cung cấp AI (nếu cần) đặt ở `~/.becutit/gateway.env` (Windows: `%USERPROFILE%\.becutit\gateway.env`), ngoài repo, dùng chung mọi checkout. Tên các biến xem `.env.example`.

### Trang giới thiệu và đường dẫn đến app

Giữ app học và Gateway đang chạy. Mở terminal khác ở gốc repo và chạy `corepack pnpm --filter @vietlearning/landing dev`. Trang giới thiệu thường mở ở `http://localhost:5173`; nút **Bắt đầu học** phải đưa sang app học ở `http://localhost:3000`. Nếu app chạy ở địa chỉ khác, đặt biến môi trường **`LANDING_APP_ORIGIN`** của tiến trình chạy landing trước khi khởi động hoặc build, rồi thử lại cả nút Đăng nhập và các liên kết cuối trang.

Khi triển khai, đặt `LANDING_APP_ORIGIN` thành địa chỉ HTTPS của **app học**, không phải Gateway hay chính trang giới thiệu. Bản mặc định không kèm APK phát hành: nút **Tải APK (Sắp có)** không tải tệp. Chỉ bật tải sau khi đã lưu trữ bản APK có chữ ký và tạo đúng `apps/landing/apk-release.json` theo [quy trình phát hành](docs/van-hanh/PHAT-HANH-BAN-MOI.md). Không dùng tệp mẫu E2E để phát hành.

### Thử trên Android bằng Windows

1. **Chọn đúng Gateway.** Máy ảo Android dùng `http://10.0.2.2:4000` (như hai bản debug trong CI). Điện thoại thật dùng Gateway HTTPS có chứng chỉ hợp lệ hoặc, chỉ khi thử với dữ liệu mẫu trên Wi-Fi riêng, dùng IP LAN của máy tính chạy Gateway (xem `ipconfig`). Không dùng `localhost` của điện thoại để chỉ máy tính.
2. **Chạy Gateway.** Cho phép origin của app Android `https://localhost` trong danh sách `CORS_ORIGIN` phía Gateway, giữ các origin cần dùng khác. Khi thử LAN, kiểm tra Gateway lắng nghe trên IP LAN và chỉ cho phép thiết bị thử truy cập cổng 4000 trên mạng riêng. Khởi động lại Gateway sau khi đổi cấu hình. Mở `http://<IP-LAN>:4000/healthz` trên điện thoại để kiểm kết nối.
3. **Dựng lại APK** mỗi khi đổi URL hoặc cờ. Ví dụ PowerShell chạy ở gốc repo sau khi cài phụ thuộc (thay IP bằng IP thật):

```powershell
$env:VITE_GATEWAY_URL = 'http://192.168.1.20:4000'
corepack pnpm --filter @vietlearning/host-shell android:apk:win -Flavor apk
adb install -r apps/host-shell/android/app/build/outputs/apk/apk/debug/app-apk-debug.apk
```

4. **Kiểm bằng chính APK vừa cài.** Mở bằng khách, thử một bài rồi kiểm tra tiến độ khi mở lại. Muốn thử nhắn tin/cuộc gọi, đặt `VITE_CHAT_ENABLED=true` trước khi build và bật `CHAT_ENABLED=true` ở Gateway. Đăng nhập Google cần `VITE_GOOGLE_WEB_CLIENT_ID` cùng [chứng chỉ ký có SHA-1 đã đăng ký](docs/van-hanh/KY-APK.md). APK debug CI không dùng khóa ký chung của nhóm. Đây không phải bản phát hành; bản release bắt buộc Gateway HTTPS.

### Kiến trúc ghép MFE cho mobile (quyết định 2026-11-15)
- Bản mobile/PWA/Capacitor **không dùng Module Federation runtime**: Host import điểm vào công khai
  (`src/index.ts`) của từng remote bằng `import()` động, Vite tách mỗi màn hình thành một chunk riêng.
  Lý do: tránh waterfall `remoteEntry.js` trên 4G, chỉ một bản React, chạy offline và đóng gói store được.
- Nguyên tắc 7 (không import chéo remote) được ép bằng công cụ: `pnpm lint:boundaries`.
- Thử PWA/offline: `pnpm build` rồi `pnpm --filter @vietlearning/host-shell preview`
  (Service Worker chỉ đăng ký ở bản build, không chạy ở `pnpm dev`).

### Gateway
- Thứ tự nạp cấu hình (biến đã có không bị ghi đè): biến môi trường của tiến trình → `apps/gateway/.env` → `~/.becutit/gateway.env`; kiểm tra bằng Zod khi khởi động.
- Một biến để trống trong `apps/gateway/.env` vẫn được tính là đã có, nên che mất giá trị ở `~/.becutit/gateway.env`.
- `CORS_ORIGIN` là danh sách origin được phép; không chấp nhận `*`.
- Production bắt buộc `JWT_SECRET`. `AUTH_REQUIRED` mặc định **bật** ở mọi môi trường (người học nhận tài khoản khách); chỉ đặt `false` cho test cô lập.

---

## 📚 4. Tài Liệu Kỹ Thuật Tham Khảo (Trong thư mục `docs/`)
- `docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx`: Báo cáo thiết kế kỹ thuật 3.0, 16 mục, khớp với mã trên main ngày 23/12/2026. Dựng và kiểm bằng `tools/tai-lieu-tdd/`.
- `docs/bao-cao/so-do-kien-truc.png`, `docs/bao-cao/so-do-the-ai.png`: Sơ đồ kiến trúc và đường đi của một thẻ AI.
- `docs/bao-cao/interactive_architecture.html`: Trang mô phỏng của đợt đầu dự án (F0, SM-2, Voice Turn). Phần kiến trúc trong đó đã lỗi thời.
- `docs/bao-cao/02_Bao_cao_ky_thuat_TDD_UIT.pdf`: Báo cáo kỹ thuật gốc đồ án SE405.R11.
- `docs/README.md`: bản đồ toàn bộ thư mục tài liệu.
- `docs/archive/`: Thư mục lưu trữ các bản thảo và tài liệu trung gian.
