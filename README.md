<p align="center">
  <img src="docs/anh-readme/bia.webp" alt="Học tiếng Việt cùng Bé Cu Tít" width="100%">
</p>

# 🌟 Học Tiếng Việt Cùng Bé Cu Tít (Agentic Vietnamese Learning)

<p align="center">
  <img alt="React Native 0.88" src="https://img.shields.io/badge/React%20Native%200.88-20232A?style=for-the-badge&logo=react&logoColor=61DAFB">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React%2018-087EA4?style=for-the-badge&logo=react&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white">
  <img alt="Kotlin" src="https://img.shields.io/badge/Kotlin-7F52FF?style=for-the-badge&logo=kotlin&logoColor=white">
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white">
  <img alt="Gemini" src="https://img.shields.io/badge/Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js%2024-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white">
  <img alt="pnpm 12" src="https://img.shields.io/badge/pnpm%2012-F69220?style=for-the-badge&logo=pnpm&logoColor=white">
</p>

> **Đồ án môn học:** Chuyên đề Mobile and Pervasive Computing (SE405.R11)  
> **Trường:** Đại học Công nghệ Thông tin – ĐHQG-HCM (UIT)

Ứng dụng dạy tiếng Việt cho người nước ngoài: sáu thanh điệu, cách xưng hô, khác biệt ba miền, và trò chuyện với gia sư AI Bé Cu Tít.

<table>
  <tr>
    <td align="center" width="20%"><img src="packages/ui/assets/cutit/cutit-nhac-hoc.webp" alt="" height="110"><br><b>Học theo lộ trình</b><br><sub>Bài ngắn từ nguyên âm tới câu giao tiếp</sub></td>
    <td align="center" width="20%"><img src="packages/ui/assets/cutit/cutit-noi.webp" alt="" height="110"><br><b>Trò chuyện với AI</b><br><sub>Hỏi bằng chữ, giọng nói hoặc ảnh</sub></td>
    <td align="center" width="20%"><img src="packages/ui/assets/cutit/cutit-nghe.webp" alt="" height="110"><br><b>Luyện thanh điệu</b><br><sub>So giọng của mình với đường cao độ mẫu</sub></td>
    <td align="center" width="20%"><img src="packages/ui/assets/cutit/cutit-suy-nghi.webp" alt="" height="110"><br><b>Xưng hô, ba miền</b><br><sub>Chọn đúng cách gọi, nghe giọng Bắc, Trung, Nam</sub></td>
    <td align="center" width="20%"><img src="packages/ui/assets/cutit/cutit-chao.webp" alt="" height="110"><br><b>Học cùng bạn bè</b><br><sub>Kết bạn, nhắn tin, gọi, đặt mục tiêu chung</sub></td>
  </tr>
</table>

| Phần | Mở ở đâu | Tình trạng (30/12/2026) |
| :--- | :--- | :--- |
| Trang giới thiệu | [becutit.me](https://becutit.me) | 🟢 Đang chạy |
| App web | [app.becutit.me](https://app.becutit.me) | 🟢 Đang chạy, học được không cần tài khoản |
| App Android (Capacitor) | [becutit.me/tai-apk](https://becutit.me/tai-apk) | 🟢 Có APK đã ký, Android 6 trở lên |
| App React Native | `apps/mobile` | 🟡 Mã đã ở `main`, dựng được APK bản thử, chạy trên máy ảo Android và iOS Simulator. Chưa thay bản Capacitor |
| Trang quản trị | [admin.becutit.me](https://admin.becutit.me) | 🟢 Đang chạy, chỉ dành cho người vận hành |
| Gateway | `apps/gateway` | 🟡 Chạy trên một máy chủ thử. Chưa có môi trường production riêng |

---

## 📸 Hình Ảnh Ứng Dụng

### App React Native (chụp trên máy ảo Android)

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/anh-readme/rn-hoc.webp" alt="Lộ trình học" width="210"><br><b>Lộ trình học</b></td>
    <td align="center" width="25%"><img src="docs/anh-readme/rn-tro-chuyen.webp" alt="Trò chuyện với Bé Cu Tít" width="210"><br><b>Trò chuyện với Bé Cu Tít</b></td>
    <td align="center" width="25%"><img src="docs/anh-readme/rn-thanh-dieu.webp" alt="Luyện thanh điệu" width="210"><br><b>Luyện thanh điệu</b></td>
    <td align="center" width="25%"><img src="docs/anh-readme/rn-ngoai-tuyen.webp" alt="Học khi mất mạng" width="210"><br><b>Học khi mất mạng</b></td>
  </tr>
</table>

### App web, trang giới thiệu và trang quản trị

<table>
  <tr>
    <td align="center" width="26%" rowspan="2"><img src="docs/anh-readme/web-ban-be.webp" alt="App web: Bạn bè" width="210"><br><b>App web: Bạn bè</b><br><sub>Dữ liệu mẫu</sub></td>
    <td align="center"><img src="docs/anh-readme/trang-gioi-thieu.webp" alt="Trang giới thiệu" width="560"><br><b>Trang giới thiệu becutit.me</b></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/anh-readme/trang-quan-tri.webp" alt="Trang quản trị" width="560"><br><b>Trang quản trị: bật, tắt tính năng và giới hạn</b><br><sub>Bản chạy thử trên máy</sub></td>
  </tr>
</table>

### Kiến trúc tổng thể

```mermaid
flowchart TB
  subgraph C["📱 Phía người dùng"]
    RN["App React Native<br/>Android, iOS"]
    WEB["App web<br/>8 gói màn hình mfe-*"]
    LAND["Trang giới thiệu"]
    ADMIN["Trang quản trị"]
  end
  PKG["📦 10 thư viện dùng chung<br/>contracts, content, exercises, audio-dsp..."]
  GW["⚙️ Gateway Fastify<br/>tài khoản, đồng bộ, chat, gọi, hạn mức AI"]
  DB[("🗄️ PostgreSQL")]
  AI["🤖 Dịch vụ AI<br/>Gemini, Groq, OpenRouter"]
  RN --> GW
  WEB --> GW
  ADMIN --> GW
  LAND -->|Bắt đầu học| WEB
  PKG -.-> RN
  PKG -.-> WEB
  PKG -.-> GW
  GW --> DB
  GW --> AI
  classDef app fill:#CFE8D5,stroke:#266349,color:#12301F,stroke-width:2px
  classDef web fill:#CDE6F2,stroke:#246E8C,color:#0E2F3D,stroke-width:2px
  classDef adm fill:#E0D8F5,stroke:#604E96,color:#261C47,stroke-width:2px
  classDef gw fill:#FBE3B5,stroke:#B06818,color:#46290A,stroke-width:2px
  classDef data fill:#F8D3C6,stroke:#C84C28,color:#4A1A0B,stroke-width:2px
  class RN app
  class WEB,LAND web
  class ADMIN,PKG adm
  class GW gw
  class DB,AI data
```

---

## 🏛️ 1. Cấu Trúc Monorepo

Tổ chức theo **Turborepo + PNPM Workspaces**: 13 ứng dụng trong `apps/` (app web, app React Native, Gateway, trang quản trị, trang giới thiệu và 8 gói màn hình `mfe-*`) cùng 10 thư viện trong `packages/`. Các `mfe-*` được **ghép vào app web lúc build**.

Riêng `apps/mobile` không nằm trong workspace pnpm: nó dùng **npm** và `package-lock.json` riêng để phiên bản React của nó không ảnh hưởng phần web.

```text
.
├── AGENTS.md                 # luật cho AI agent và lập trình viên
├── README.md                 # giới thiệu, sơ đồ này, cách chạy
├── apps/
│   ├── host-shell/           # app web: khung, thanh tab, PWA, Capacitor Android/iOS, ghép MFE lúc build
│   ├── mobile/               # app React Native (Android, iOS), dùng npm riêng
│   ├── gateway/              # backend Fastify: AI (STT/TTS/LLM/Vision), tài khoản, đồng bộ, chat, gọi
│   ├── admin/                # trang quản trị: nội dung, phát hành, người học, nhân viên, thông báo, góp ý, báo cáo chat, số liệu, nhật ký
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
│   ├── chup-slide/           # Playwright chụp ảnh cho slide tính năng
│   ├── content/              # lưu lại gói nội dung đóng sẵn trong app (`pnpm content:snapshot`)
│   ├── media/                # dựng gói tranh, mặt chibi
│   ├── intro-qa/             # kiểm riêng các bài nhập môn
│   ├── net-chu/              # vẽ bảng duyệt nét chữ tô
│   ├── may-ao/               # chụp màn hình, thử app trên máy ảo Android
│   ├── phu-test/             # kiểm mọi route và màn đều có test
│   ├── ai-dang-giu/          # dò xem ai đang giữ một tệp trước khi sửa
│   ├── pr-overlap/           # CI nhắc khi hai PR sửa cùng tệp
│   ├── tong-hop/             # bản tổng hợp hằng ngày của GitHub Actions
│   ├── van-hanh/             # đồng bộ số phiên bản, nạp khóa phát hành
│   └── n8n/                  # cấu hình n8n để dành, hiện không cần cài
├── deploy/azure/             # sao lưu và thử khôi phục cho máy chủ thử
├── .github/workflows/        # CI, phát hành, dựng và thử app trên máy ảo
└── docs/                     # tài liệu; xem docs/README.md
    ├── bao-cao/              # TDD docx, đề bài pdf, sơ đồ kiến trúc, mô phỏng html
    ├── van-hanh/             # phát hành, ký APK, sao lưu, sự cố
    ├── nhat-ky/viec/         # nhật ký, mỗi việc một tệp
    └── bang-chung/           # ảnh chụp kiểm thử theo đợt
```

---

## 👥 2. Phân Công Thành Viên

| Thành viên | Vai trò |
| :--- | :--- |
| **Võ Phi Hùng** | **Tech Lead**, app React Native, backend, trang quản trị và hạ tầng |
| **Đỗ Hoàng Hiếu** | Lộ trình học, luyện tập, hồ sơ và bạn bè |
| **Trịnh Ngọc Ánh** | Trò chuyện với AI, luyện phát âm và camera |
| **Huỳnh Anh Quốc** | Nội dung học, giọng đọc ba miền, xưng hô và văn hóa |

---

## 🚀 3. Hướng Dẫn Bắt Đầu Nhanh (Quick Start)

### Điều kiện tiên quyết:
- **Node.js 24** và **pnpm 12.9.1** qua Corepack như CI. Node 20 không đủ cho toàn bộ dự án (`unpdf` cần Node 22 trở lên, Lighthouse cần từ 22.19).
- Chỉ khi dựng APK Capacitor: **JDK 21**, Android SDK Platform **35**, Build Tools và Platform Tools (`adb`). Trên Windows, script dùng PowerShell 7 (`pwsh`), tìm Microsoft OpenJDK 21 và SDK trong `%LOCALAPPDATA%\Android\Sdk`. Nếu cài chỗ khác, đặt `ANDROID_HOME` và truyền `-JavaHome` cho script.
- Chỉ khi dựng app React Native: **JDK 17**, Android SDK Platform **37**, Build Tools 37 và NDK 27.1. Bản iOS cần macOS, Xcode và CocoaPods.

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

Không cần cài PostgreSQL để bắt đầu: thiếu `DATABASE_URL` thì Gateway tự dùng PGlite, dữ liệu nằm trong `apps/gateway/.data/`.

Khóa nhà cung cấp AI (nếu cần) đặt ở `~/.becutit/gateway.env` (Windows: `%USERPROFILE%\.becutit\gateway.env`), ngoài repo, dùng chung mọi checkout. Tên các biến xem `.env.example`.

### Trang quản trị

1. Đặt `ADMIN_MFA_KEY` và `ADMIN_JWT_SECRET` trong `~/.becutit/gateway.env`. Thiếu một trong hai thì trang báo `admin_disabled`. Cách sinh khóa: [hướng dẫn đăng nhập quản trị](docs/van-hanh/QUAN-TRI-DANG-NHAP.md).
2. Dừng Gateway (PGlite chỉ cho một tiến trình mở), rồi tạo tài khoản đầu tiên. Lệnh hỏi mật khẩu và in mã mời dùng một lần:

```bash
corepack pnpm --filter @vietlearning/gateway admin:create --username <tên> --role owner
```

3. Chạy lại Gateway, mở terminal khác và chạy `corepack pnpm --filter @vietlearning/admin dev`. Trang mở ở `http://localhost:5180`. Nhập mã mời và đăng ký mã 6 số ở lần đăng nhập đầu.

### Trang giới thiệu và đường dẫn đến app

Giữ app học và Gateway đang chạy. Mở terminal khác ở gốc repo và chạy `corepack pnpm --filter @vietlearning/landing dev`. Trang giới thiệu thường mở ở `http://localhost:5173`; nút **Bắt đầu học** phải đưa sang app học ở `http://localhost:3000`. Nếu app chạy ở địa chỉ khác, đặt biến môi trường **`LANDING_APP_ORIGIN`** của tiến trình chạy landing trước khi khởi động hoặc build, rồi thử lại cả nút Đăng nhập và các liên kết cuối trang.

Khi triển khai, đặt `LANDING_APP_ORIGIN` thành địa chỉ HTTPS của **app học**, không phải Gateway hay chính trang giới thiệu. Trang đang chạy ở becutit.me có APK đã ký, do luồng [tự phát hành khi gộp vào `main`](docs/van-hanh/TU-DONG-PHAT-HANH.md) đăng. Bản dựng trên máy thì mặc định không kèm APK: nút **Tải APK (Sắp có)** không tải tệp. Chỉ bật tải sau khi đã lưu trữ bản APK có chữ ký và tạo đúng `apps/landing/apk-release.json` theo [quy trình phát hành](docs/van-hanh/PHAT-HANH-BAN-MOI.md). Không dùng tệp mẫu E2E để phát hành.

### App React Native (`apps/mobile`)

Chạy từ gốc repo. Trên Windows thay dòng cuối bằng `gradlew.bat assembleDebug`.

```bash
# 1. Cài và dựng các gói dùng chung
corepack pnpm install --frozen-lockfile
corepack pnpm exec turbo run build --filter=@vietlearning/api-client... --filter=@vietlearning/gateway... --filter=@vietlearning/shared...

# 2. Cài thư viện riêng của app và kiểm kiểu
cd apps/mobile
npm ci
npm run typecheck

# 3. Dựng APK bản thử
cd android
./gradlew assembleDebug
```

APK nằm ở `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`, cần Android 7 trở lên. Mã JavaScript đã đóng sẵn trong APK, nên không cần máy chủ dev, nhưng sửa mã xong phải dựng và cài lại.

- **Máy ảo:** bản thử mặc định gọi Gateway ở `http://10.0.2.2:4030`. Mở terminal khác ở gốc repo và chạy `node apps/mobile/scripts/smoke-gateway.mjs` (dữ liệu trong RAM, không cần khóa AI), rồi `adb install -r` tệp APK trên.
- **Gateway khác hoặc điện thoại thật:** dựng lại với `-PgatewayUrl=<địa chỉ Gateway>`. Điện thoại thật thường cần thêm `-PreactNativeArchitectures=arm64-v8a`.
- Bản thử có tên gói `vn.edu.uit.becutit.rn`, cài cạnh app Capacitor và không đè lên nó.
- Chưa kiểm trên điện thoại thật; đăng nhập Google và thông báo đẩy cần cấu hình riêng lúc dựng. Ký và phát hành: [PHAT-HANH-RN.md](docs/van-hanh/PHAT-HANH-RN.md). Dựng cho iOS Simulator: [apps/mobile/README.md](apps/mobile/README.md).

### Thử app Capacitor trên Android bằng Windows

1. **Chọn đúng Gateway.** Máy ảo Android dùng `http://10.0.2.2:4000` (như hai bản debug trong CI). Điện thoại thật dùng Gateway HTTPS có chứng chỉ hợp lệ hoặc, chỉ khi thử với dữ liệu mẫu trên Wi-Fi riêng, dùng IP LAN của máy tính chạy Gateway (xem `ipconfig`). Không dùng `localhost` của điện thoại để chỉ máy tính.
2. **Chạy Gateway.** Cho phép origin của app Android `https://localhost` trong danh sách `CORS_ORIGIN` phía Gateway, giữ các origin cần dùng khác. Khi thử LAN, kiểm tra Gateway lắng nghe trên IP LAN và chỉ cho phép thiết bị thử truy cập cổng 4000 trên mạng riêng. Khởi động lại Gateway sau khi đổi cấu hình. Mở `http://<IP-LAN>:4000/healthz` trên điện thoại để kiểm kết nối.
3. **Dựng lại APK** mỗi khi đổi URL hoặc cờ. Ví dụ PowerShell chạy ở gốc repo sau khi cài phụ thuộc (thay IP bằng IP thật):

```powershell
$env:VITE_GATEWAY_URL = 'http://192.168.1.20:4000'
corepack pnpm --filter @vietlearning/host-shell android:apk:win -Flavor apk
adb install -r apps/host-shell/android/app/build/outputs/apk/apk/debug/app-apk-debug.apk
```

4. **Kiểm bằng chính APK vừa cài.** Mở bằng khách, thử một bài rồi kiểm tra tiến độ khi mở lại. Muốn thử nhắn tin/cuộc gọi, đặt `VITE_CHAT_ENABLED=true` trước khi build và bật `CHAT_ENABLED=true` ở Gateway. Đăng nhập Google cần `VITE_GOOGLE_WEB_CLIENT_ID` cùng [chứng chỉ ký có SHA-1 đã đăng ký](docs/van-hanh/KY-APK.md). APK debug CI không dùng khóa ký chung của nhóm. Đây không phải bản phát hành; bản release bắt buộc Gateway HTTPS.

### Kiến trúc ghép MFE cho web và Capacitor (quyết định 2026-11-15)
- Bản web/PWA/Capacitor **không dùng Module Federation runtime**: Host import điểm vào công khai
  (`src/index.ts`) của từng remote bằng `import()` động, Vite tách mỗi màn hình thành một chunk riêng.
  Lý do: tránh waterfall `remoteEntry.js` trên 4G, chỉ một bản React, chạy offline và đóng gói store được.
- Nguyên tắc 7 (không import chéo remote) được ép bằng công cụ: `pnpm lint:boundaries`.
- Thử PWA/offline: `pnpm build` rồi `pnpm --filter @vietlearning/host-shell preview`
  (Service Worker chỉ đăng ký ở bản build, không chạy ở `pnpm dev`).
- App React Native dựng bằng Re.Pack và Rspack. Phần bài tập là một gói Module Federation riêng, nhưng được **nhúng sẵn trong APK**, không tải từ mạng.

### Gateway
- Thứ tự nạp cấu hình (biến đã có không bị ghi đè): biến môi trường của tiến trình → `apps/gateway/.env` → `~/.becutit/gateway.env`; kiểm tra bằng Zod khi khởi động.
- Một biến để trống trong `apps/gateway/.env` vẫn được tính là đã có, nên che mất giá trị ở `~/.becutit/gateway.env`.
- `CORS_ORIGIN` là danh sách origin được phép; không chấp nhận `*`.
- Production bắt buộc `JWT_SECRET`, `AUDIT_IP_SALT` và `AUTH_OTP_PEPPER`, ba giá trị khác nhau. `AUTH_REQUIRED` mặc định **bật** ở mọi môi trường (người học nhận tài khoản khách); chỉ đặt `false` cho test cô lập.
- Trên máy dev, thiếu `JWT_SECRET` thì Gateway tự sinh khóa mới mỗi lần chạy.

### Kiểm thử

```bash
corepack pnpm build
corepack pnpm test
corepack pnpm lint:boundaries

# app React Native
cd apps/mobile && npm test
```

`main` chỉ nhận thay đổi qua pull request có kiểm tra `verify` xanh. Quy trình nhận việc ở [AGENTS.md](AGENTS.md) và [docs/QUY-TRINH-NHOM.md](docs/QUY-TRINH-NHOM.md).

---

## 📚 4. Tài Liệu Kỹ Thuật Tham Khảo (Trong thư mục `docs/`)
- `docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx`: Báo cáo thiết kế kỹ thuật 3.1, 16 mục, khớp với mã trên main ngày 29/12/2026 (trước khi app React Native vào `main` nên chưa mô tả app này). Dựng và kiểm bằng `tools/tai-lieu-tdd/`.
- `docs/bao-cao/so-do-kien-truc.png`, `docs/bao-cao/so-do-the-ai.png`: Sơ đồ kiến trúc và đường đi của một thẻ AI.
- `docs/bao-cao/interactive_architecture.html`: Trang mô phỏng của đợt đầu dự án (F0, SM-2, Voice Turn). Phần kiến trúc trong đó đã lỗi thời.
- `docs/bao-cao/02_Bao_cao_ky_thuat_TDD_UIT.pdf`: Báo cáo kỹ thuật gốc đồ án SE405.R11.
- `docs/van-hanh/`: phát hành, ký APK, sao lưu, đăng nhập quản trị, xử lý sự cố.
- `docs/README.md`: bản đồ toàn bộ thư mục tài liệu.
- `docs/archive/`: Thư mục lưu trữ các bản thảo và tài liệu trung gian.
