# Mở rộng Bé Cu Tít lên iOS: kế hoạch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa Bé Cu Tít lên iPhone, theo hai mức: (1) cho đồ án, 0 đồng, không cần Mac, iPhone hay tài khoản Apple; (2) cho bản mở rộng sau này, khi có tài khoản Apple trả phí.

**Architecture:** Giữ nguyên Capacitor 7 và toàn bộ mã web (host-shell + các MFE ghép lúc build). iOS chỉ thêm thư mục `apps/host-shell/ios/` do `cap add ios` sinh, cùng vài nhánh `'ios'` trong `packages/native`. Việc build iOS chạy trên máy macOS miễn phí của GitHub Actions (repo công khai), vì máy dev là Windows.

**Tech Stack:** Capacitor 7 (`@capacitor/ios`), Xcode 16.4 trên runner `macos-15` của GitHub Actions, iOS Simulator (`xcrun simctl`), Playwright WebKit (chạy trên Windows), Firebase Cloud Messaging + APNs (chỉ ở giai đoạn trả phí).

**Spec:** Không có spec riêng. Mục 1–4 của tài liệu này đóng vai spec: phương án, mục tiêu, những gì không làm và khuyến nghị. Liên quan: `docs/superpowers/specs/2026-11-25-ban-be-design.md` (mục 8: push/quyền, ghi "iOS: ngoài phạm vi"), `docs/thiet-ke/DE-XUAT-TRIEN-KHAI.md`.

**Trạng thái:** CHỈ LÀ KẾ HOẠCH. PR này không thêm nền tảng iOS, không cài gói và không đăng ký dịch vụ nào.

---

## 1. Tóm tắt dễ hiểu (đọc trước)

- **Vấn đề chính là công cụ, không phải mã nguồn.** Mã web của app (React) đã chạy được trên iPhone. Thứ còn thiếu là Xcode, phần mềm chỉ chạy trên macOS, để đóng gói ra app iOS. Đổi sang React Native **không** giải quyết được việc này, vì React Native cũng cần Xcode hoặc máy build trên mây.
- **Có cách làm 0 đồng cho đồ án:**
  1. Mở app bằng Safari trên iPhone và "Thêm vào Màn hình chính" (PWA). Cách này đã chạy được ngay, không phải làm gì thêm.
  2. Dùng máy macOS **miễn phí** của GitHub Actions để build app Capacitor cho **iPhone ảo (Simulator)**, chạy thử và chụp màn hình làm bằng chứng. Không cần ký và không cần tài khoản Apple.
  3. Chạy bộ e2e trên **WebKit**, nhân của Safari, ngay trên Windows bằng Playwright, giả lập khung iPhone.
- **Cách 0 đồng không làm được:** cài app thật lên iPhone thật lâu dài, phát qua TestFlight, nhận thông báo đẩy trên iOS, hay gọi video khi app chạy nền. Những việc này cần **Apple Developer Program 99 USD/năm**.
- **Khuyến nghị:** đồ án dừng ở PWA + bản build Simulator + e2e WebKit, và ghi phần còn lại vào mục "Hướng mở rộng" của báo cáo (mục 9, có đoạn dán sẵn).

## 2. Mục tiêu / không làm

**Mục tiêu (đồ án):**
- G1. Chứng minh app chạy trên iOS khi chưa có Mac hay iPhone: có ảnh chụp app Capacitor trên iOS Simulator do CI sinh ra, và có e2e WebKit xanh cho luồng chính.
- G2. Mã `packages/native` biết nền tảng `'ios'`, không ngầm rơi về nhánh web ở những chỗ sai.
- G3. Có đường đi rõ cho bản mở rộng, kèm danh sách việc chỉ người dùng làm được.

**Không làm (trong đồ án):** trả 99 USD; TestFlight hay App Store; push iOS; CallKit/PushKit; gọi nền trên iOS; viết lại bằng React Native/Expo; thuê Mac; cài app qua Sideloadly bằng Apple ID.

**Phản mục tiêu:** đưa khóa (APNs `.p8`, `GoogleService-Info.plist`, chứng chỉ ký) vào repo công khai; để CI phụ thuộc dịch vụ trả phí; làm hỏng hay chậm CI Android/web hiện có.

## 3. Nghiên cứu (nguồn, ngày, mức xác minh)

Ký hiệu: **[XM 02/12/2026]** = đã đọc trực tiếp trang gốc hôm nay. **[?]** = chỉ thấy trong kết quả tìm kiếm, nguồn thứ ba hoặc các nguồn mâu thuẫn nhau, cần đối chiếu lại lúc làm. Giá và điều kiện đều có thể thay đổi.

### 3.1 Capacitor trên iOS
| Điều | Giá trị | Mức | Nguồn |
|---|---|---|---|
| Capacitor 7: iOS tối thiểu | iOS 14+ | XM 02/12/2026 | [capacitorjs.com/docs/v7/ios](https://capacitorjs.com/docs/v7/ios) |
| Capacitor 7: Xcode tối thiểu | Xcode 16.0+ (Xcode chỉ chạy trên macOS) | XM 02/12/2026 | như trên |
| Capacitor 7: quản lý gói native | Mặc định CocoaPods; từ Capacitor 6 có thể chọn SPM | XM (trang v7 nói CocoaPods; SPM ở trang riêng) | như trên, [v7/ios/spm](https://capacitorjs.com/docs/v7/ios/spm) |
| Bản v7 | Trang ghi "no longer actively maintained" | XM 02/12/2026 | như trên |
| Capacitor 8 | Cần Xcode 26.0+, Node 22+, deployment target iOS 15; mặc định SPM | XM 02/12/2026 | [capacitorjs.com/docs/updating/8-0](https://capacitorjs.com/docs/updating/8-0) |
| CocoaPods trunk chuyển sang chỉ đọc ngày 02/12/2026 | Các bản cũ vẫn tải được | [?] (một nguồn: RevenueCat) | [RevenueCat](https://www.revenuecat.com/docs/sdk-guides/capacitor-cocoapods-to-spm-migration) |
| App Store/TestFlight: từ 28/04/2026 mọi bản tải lên App Store Connect phải build bằng **Xcode 26 trở lên với SDK iOS 26** | Áp cho mọi bản tải lên | XM 02/12/2026 | [developer.apple.com/news/upcoming-requirements](https://developer.apple.com/news/upcoming-requirements/) |

**Hệ quả:** để build Simulator cho đồ án, dùng Xcode 16.4, đúng mức Capacitor 7 hỗ trợ chính thức. Để lên TestFlight thì bắt buộc Xcode 26. Khi đó hoặc dùng Capacitor 7 với Xcode 26 (**[?]** chưa xác minh là chạy được), hoặc nâng Capacitor 8 cho **cả Android và iOS** (Node 22, plugin bản 8). Đây là rủi ro lớn nhất của giai đoạn trả phí (R1). Tin tốt: runner `macos-15` cài **cả Xcode 16.x lẫn 26.x** (3.2), nên kiểm được R1 **miễn phí ngay trong Giai đoạn I** bằng một job phụ build Simulator với Xcode 26 (Task 3, Bước 6).

### 3.2 Build iOS khi không có Mac
| Dịch vụ | Miễn phí | Ghi chú | Mức | Nguồn |
|---|---|---|---|---|
| **GitHub Actions** runner macOS chuẩn | **Miễn phí, không giới hạn cho repo công khai** (repo này đã công khai từ 22/11) | Nhãn arm64 (M1, 3 CPU, 7 GB): `macos-latest`, `macos-15`, `macos-26`; có thêm bản Intel. `macos-latest` trỏ tới macos-26 (suy ra từ liên kết trong bảng, trang không ghi thành câu). Runner "larger" thì luôn tính phí. Image `macos-15` (20261123): Xcode **16.0–16.4 (mặc định 16.4)** và 26.0.1–26.3; Simulator iOS 18.5/18.6/26.x, có "iPhone 16". Image `macos-26`: chỉ có Xcode 26.x | XM 02/12/2026 | [docs.github.com: github-hosted-runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [README macos-15-arm64](https://github.com/actions/runner-images/blob/main/images/macos/macos-15-arm64-Readme.md), [README macos-26-arm64](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md) |
| Codemagic | 500 phút macOS M2/tháng cho tài khoản cá nhân (không áp cho Team); vượt thì 0,095 USD/phút | Phải đăng ký tài khoản bên ngoài | XM 02/12/2026 (trang cập nhật 24/11/2026) | [docs.codemagic.io/billing/pricing](https://docs.codemagic.io/billing/pricing/) |
| Xcode Cloud | 25 giờ/tháng, **chỉ khi đã là thành viên Apple Developer Program** (99 USD) | Không phải 0 đồng | XM 02/12/2026 | [developer.apple.com/xcode-cloud/get-started](https://developer.apple.com/xcode-cloud/get-started) |
| Bitrise Hobby | 300 hoặc 500 credit/tháng (1 credit = 30 giây trên macOS) | Các nguồn mâu thuẫn; có nguồn nói phải nhập thẻ | [?] | [bitrise.io/plans-pricing](https://bitrise.io/plans-pricing) |
| MacinCloud (thuê Mac từ xa) | Không miễn phí; khoảng 1 USD/giờ trả theo giờ, gói riêng khoảng 125–165 USD/tháng | Các nguồn lệch nhau | [?] | [macincloud.freshdesk.com](https://macincloud.freshdesk.com/support/solutions/articles/8000044698-what-is-macincloud-s-pay-as-you-go-server-plan-) |

**Chọn GitHub Actions:** đã dùng sẵn cho CI, không phải đăng ký thêm dịch vụ, 0 đồng và không giới hạn phút. Simulator chạy được trên runner nên chụp được màn hình.

### 3.3 Ký và phân phối
| Điều | Giá trị | Mức | Nguồn |
|---|---|---|---|
| Apple Developer Program | 99 USD/năm | [?] (con số lấy từ kết quả tìm kiếm, chưa đọc trên trang giá của Apple) | [developer.apple.com/programs](https://developer.apple.com/programs/) |
| Miễn phí | Chỉ cho **pháp nhân**: tổ chức phi lợi nhuận, **cơ sở giáo dục được công nhận**, cơ quan nhà nước. **Cá nhân không xin được**. App được miễn phí thì không được bán hay có mua trong app | XM 02/12/2026 | như trên |
| Sinh viên | Không có chương trình riêng. Trường xin miễn phí rồi mời sinh viên vào nhóm với vai trò Developer. iOS Developer University Program đã dừng từ 15/05/2024 | [?] (thông tin dừng chương trình lấy từ kết quả tìm kiếm; trang fee-waiver không nhắc tới) | [Apple onboarding kit PDF](https://education-static.apple.com/geo/uk/education/atlc/AppleDeveloperProgram_FeeWaiverforEducation_OnboardingKit.pdf), [developer.apple.com/support/university](https://developer.apple.com/support/university/) |
| Apple ID miễn phí ("Personal Team") | Cài lên máy thật chỉ chạy được 7 ngày, tối đa 3 app; **không bật được Push** | [?] (diễn đàn Apple, FAQ Sideloadly) | [Apple forums](https://developer.apple.com/forums/thread/768748), [sideloadly.io/faq](https://sideloadly.io/faq) |
| Cài từ Windows bằng Sideloadly hoặc iPASide | Làm được với Apple ID miễn phí, nhưng phải đưa mật khẩu Apple ID cho công cụ bên thứ ba và cần iPhone thật | [?] | như trên |
| TestFlight | Cần tài khoản trả phí; bản tải lên phải dùng SDK iOS 26 (3.1) | [?] | như trên |

### 3.4 Khác biệt kỹ thuật iOS ở chính app này
| Chủ đề | Thực tế trong repo (đã đọc mã) | Việc phải làm trên iOS | Mức thông tin iOS |
|---|---|---|---|
| Thông báo đẩy | `push_tokens.platform` chỉ nhận `'android'` (`packages/contracts/src/db/schema.ts:1073,1081`, có CHECK trong DB). `PushTokenSchema.platform = z.literal('android')` (`packages/contracts/src/api/chat-social.ts:302`). Gateway gửi qua FCM HTTP v1 | Sửa contract trước, sau đó sinh migration bằng `db:generate`, rồi `kien-truc` rà. Tải khóa APNs `.p8` lên Firebase. Trên iOS, `@capacitor/push-notifications` trả **token APNs chứ không phải token FCM**, nên phải dùng `@capacitor-firebase/messaging` hoặc đổi token trong AppDelegate. Phía Gateway giữ nguyên (FCM chuyển tiếp sang APNs) | [?] (Capacitor docs + các hướng dẫn cộng đồng; có một nguồn cho rằng nên dùng chứng chỉ thay `.p8`) [capacitorjs.com/docs/guides/push-notifications-firebase](https://capacitorjs.com/docs/guides/push-notifications-firebase) |
| Quyền | Android có `CAMERA`, `RECORD_AUDIO` | `Info.plist`: `NSCameraUsageDescription`, `NSMicrophoneUsageDescription` (vi), thêm `NSPhotoLibraryUsageDescription` nếu `<input type=file>` mở thư viện ảnh. Thiếu khóa nào thì app **sập** khi xin quyền đó | Kiến thức chuẩn của iOS |
| Hỏi quyền nhiều lần | `getUserMedia` trong WKWebView hay hỏi lại quyền mỗi phiên. Capacitor ≥ 3.4 đã có delegate xử lý một phần | Chấp nhận; xin quyền native trước bằng AVCaptureDevice nếu thấy khó chịu | [?] [WebKit bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884), [Ionic forum](https://forum.ionicframework.com/t/prevent-for-reprompting-webrtc-webview-permissions-ios15/215240) |
| Âm thanh / TTS | `speech.ts` dùng TTS native và **tự lùi về TTS của Gateway** khi máy không có giọng `vi-VN` (lỗi `no-vietnamese-voice`). `audioEnv.ts` chỉ có nhánh Android; iOS dùng bản WEB (không im lặng) | Ổn khi chưa có thay đổi gì. Công tắc im lặng của iPhone có thể tắt tiếng Web Audio; xem `navigator.audioSession` (Safari 16.4+) hoặc AVAudioSession `.playback` cho âm thanh bài học | [?] chưa xác minh iOS có sẵn giọng tiếng Việt hay không ([Apple discussions](https://discussions.apple.com/thread/253885509)) |
| WebRTC (gọi) | Mesh P2P + TURN (Gateway) | Chạy trong WKWebView khi app ở **nền trước** (iOS 14.3+). Khi ra nền, camera/micro bị ngắt; giữ được cuộc gọi thì cần `UIBackgroundModes` + CallKit | [?] |
| Gọi đến khi app đóng | Android dùng push ưu tiên cao (spec 8.4) | Bản đầu trên iOS cũng dùng **push cảnh báo thường** (không PushKit). PushKit VoIP **bắt buộc** báo mọi cuộc gọi cho CallKit, nếu không iOS sẽ tắt app và ngừng gửi VoIP push | XM một phần: tài liệu Apple PushKit xuất hiện trong kết quả tìm kiếm [developer.apple.com/documentation/pushkit](https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit) |
| Tai thỏ / safe area | **Đã có** `viewport-fit=cover` (`apps/host-shell/index.html:5`) và `--safe-*` = `env(safe-area-inset-*)` (`apps/host-shell/src/styles/global.css:20-23`) | Không làm lại; chỉ kiểm bằng ảnh Simulator | XM (mã) |
| Bàn phím | Chưa có plugin keyboard | Kiểm ô nhập chat trên Simulator; chỉ thêm `@capacitor/keyboard` nếu bị che | — |
| Mở Cài đặt | `settings.ts` chỉ cho Android (`AppSettingsPlugin.java`) | Plugin Swift nhỏ mở `UIApplication.openSettingsURLString` | Kiến thức chuẩn của iOS |
| Tự cập nhật APK | `ApkUpdater` chỉ có ở flavor `apk` của Android | iOS **cấm** tự tải bản cài; trên iOS phải là no-op | Quy định App Store |
| **Nguồn gốc (origin) của trang** | Android phục vụ ở `https://localhost`. Gateway chỉ cho các origin trong `CORS_ORIGIN` (`apps/gateway/src/config.ts:62`, `app.ts:207-212`; mặc định chỉ `http://localhost:3000,5173`) | Capacitor iOS phục vụ ở **`capacitor://localhost`** (không đổi sang http/https được). Phải thêm `capacitor://localhost` vào `CORS_ORIGIN` (biến môi trường của Gateway, ở CI và máy chủ), nếu không mọi lời gọi Gateway từ app iOS sẽ bị CORS chặn | [?] kiến thức Capacitor, kiểm ở Task 3 |
| Service Worker | `apps/host-shell/src/update/start.ts:40` chỉ đăng ký khi có `'serviceWorker' in navigator` | WKWebView không chạy Service Worker trên scheme `capacitor://` [?]. Kiểm ở Task 3 rằng lỗi đăng ký bị bắt êm và app vẫn chạy offline nhờ tệp nằm sẵn trong app | [?] |
| Gateway http lúc dev | `allowMixedContent` chỉ áp cho Android | Simulator gọi máy chủ bằng `localhost` (không phải `10.0.2.2`). Gateway http lúc dev cần ngoại lệ ATS **chỉ ở bản Debug**; bản phát hành bắt buộc https | Kiến thức chuẩn của iOS |
| Thanh trạng thái | `SystemBarsPlugin.java` chỉ cho Android | Có thể bỏ qua cho đồ án | — |
| Góp ý | `FeedbackContextJson.platform: 'android' \| 'web'` (`schema.ts:597`) | Thêm `'ios'` (contract trước) | XM (mã) |

### 3.5 Google Sign-In và Firebase cho iOS
- `packages/native/src/identity.ts` hiện chỉ nhận `webClientId`. iOS cần thêm **iOS client ID** (tạo trong Google Cloud Console, loại "iOS", bundle `vn.edu.uit.becutit`), truyền vào `SocialLogin.initialize({ google: { webClientId, iOSClientId } })`, và khai **URL scheme đảo ngược** (`com.googleusercontent.apps.…`) ở `CFBundleURLTypes` trong `Info.plist`. [?] nguồn: [capgo.app/docs/plugins/social-login/google/ios](https://capgo.app/docs/plugins/social-login/google/ios/), [developers.google.com/identity/sign-in/ios](https://developers.google.com/identity/sign-in/ios). Client ID không phải bí mật, nhưng truyền qua biến build như hiện nay.
- Gateway kiểm `aud` của ID token. Nếu `aud` là iOS client ID thay vì web client ID thì phải thêm vào danh sách được chấp nhận. **Cần kiểm lúc làm Task 6.**
- Firebase: thêm app iOS vào dự án `be-cu-tit` và tải `GoogleService-Info.plist`. `.gitignore` **đã chặn** tệp này (PR GI-FB). Tệp đặt ở `apps/host-shell/ios/App/App/` trên máy dev, còn ở CI thì là secret.

### 3.6 Có nên đổi sang React Native/Expo?
**Không.** Lý do:
1. Cái lợi "không cần Mac" của Expo EAS Build thì runner macOS miễn phí của GitHub đã cho rồi. Còn gói EAS miễn phí lại có hàng chờ và giới hạn lượt build.
2. Toàn bộ giao diện là React DOM + Tailwind + Vite. Có 9 MFE ghép lúc build, cùng `packages/ui`, `audio-dsp` (Web Audio/AudioWorklet) và WebRTC trình duyệt. React Native không có DOM, CSS hay AudioWorklet nên phải **viết lại gần như toàn bộ client**, rồi kiểm lại a11y, i18n và size-limit.
3. Capacitor dùng một mã chung cho web, Android và iOS. Phần riêng của iOS chỉ vài plugin nhỏ (mục 3.4).
4. React Native chỉ đáng cân nhắc khi cần hiệu năng native rất cao hoặc giao diện native thuần. App học ngôn ngữ này không cần điều đó.

## 4. Các phương án

| # | Phương án | Chi phí | Làm được | Không làm được / rủi ro | Kiểm thử khi không có iPhone/Mac |
|---|---|---|---|---|---|
| **A** | **Chỉ PWA trên Safari** ("Thêm vào Màn hình chính") | 0 đ | Chạy ngay, cập nhật tức thì, offline (Service Worker) | Không có `@capacitor/*` (TTS native, nhắc học cục bộ, mở Cài đặt). Web Push chỉ khi đã thêm vào Màn hình chính (iOS 16.4+), mà app hiện **không làm web push**. Camera/micro ở chế độ standalone từng có lỗi [?]. Dữ liệu PWA tách riêng khỏi Safari | e2e Playwright **WebKit** trên Windows (gần Safari nhưng không phải Safari thật) |
| **B** | **Capacitor iOS, build Simulator trên GitHub Actions** | 0 đ (repo công khai) | App iOS thật chạy trên iPhone ảo; có ảnh chụp; bắt lỗi biên dịch/plugin; bắt sập do thiếu khóa `Info.plist` | Không cài được lên iPhone thật; không push; Simulator không có camera thật; mỗi vòng sửa phải đẩy lên CI (~10–20 phút) | Ảnh `simctl` + log; có thể mở URL nội bộ bằng `simctl openurl` |
| C | B + **Apple ID miễn phí + Sideloadly** để cài lên iPhone mượn | 0 đ | Thử camera/micro thật | Cần iPhone; app hết hạn sau 7 ngày; không push; phải nhập mật khẩu Apple ID vào công cụ bên thứ ba (**rủi ro tài khoản**, nếu làm thì dùng Apple ID phụ) | Thiết bị thật |
| D | **Apple Developer Program** + TestFlight (build trên GitHub Actions/Codemagic, hoặc Xcode Cloud 25 giờ) | 99 USD/năm (0 đ nếu **trường** xin được miễn phí) | Cài qua TestFlight, push APNs, phát hành | Bắt buộc Xcode 26 (R1); phải bảo vệ khóa ký và khóa APNs; Apple duyệt app | Người thử qua TestFlight |
| E | Thuê Mac (MacinCloud) hoặc mua Mac | ~1 USD/giờ [?], hoặc mua máy | Gỡ lỗi native trực tiếp bằng Xcode, Safari Web Inspector | Tốn tiền; vẫn cần iPhone hoặc Simulator | Đầy đủ |

**Khuyến nghị cho ĐỒ ÁN: A + B** (0 đồng, không cần tài khoản nào, Claude tự làm hết). Lý do: đủ chứng minh "chạy trên iOS" cho hội đồng, không tốn tiền và không lộ tài khoản. Phần còn lại ghi vào "Hướng mở rộng".

**Khuyến nghị cho BẢN MỞ RỘNG: D**, sau khi hỏi **trường** về chương trình miễn phí (trường đăng ký, không phải sinh viên). Chỉ cân nhắc E khi gặp lỗi native mà CI không đủ để gỡ. C chỉ là phương án tạm khi mượn được iPhone.

## Global Constraints
- Không commit `GoogleService-Info.plist`, khóa APNs `.p8`, chứng chỉ hay hồ sơ ký (`.p12`, `.mobileprovision`). Repo đang công khai.
- `appId` iOS (bundle id) = **`vn.edu.uit.becutit`**, giống Android.
- Capacitor giữ ở **7.x** cho tới Task 8 (R1); mọi `@capacitor/*` cùng major.
- Ở giai đoạn đồ án, CI iOS chỉ dùng runner chuẩn (`macos-15`), không dùng runner "larger" (tính phí).
- Job iOS **không chặn** job Android/web hiện có: đặt ở workflow riêng, chạy khi đổi `apps/host-shell/**` hoặc `packages/native/**`, hoặc chạy tay.
- Mọi chuỗi giao diện mới phải có cả vi và en (quy tắc song ngữ). Chuỗi mô tả quyền trong `Info.plist` viết tiếng Việt, kèm `en.lproj/InfoPlist.strings`.
- Contract trước (Nguyên tắc 5): đổi `platform` trong `packages/contracts` trước Gateway/app. Migration chỉ sinh bằng `db:generate`, không sửa migration cũ.
- Bản Release phải dùng Gateway https; ngoại lệ ATS chỉ có trong cấu hình Debug.

## Review Focus
1. **Thiếu khóa mô tả quyền trong `Info.plist`** khiến app sập ngay khi bấm micro/camera. Task 3 kiểm bằng script đọc plist.
2. **Nhánh `Capacitor.getPlatform()` coi iOS là web** ở chỗ không nên (ví dụ nhắc học cục bộ bị ẩn trên iOS dù plugin chạy được). Task 4 có test cho từng bridge với `'ios'`.
3. **Màn hình bị tai thỏ hoặc thanh home che** (tab bar, nút gửi chat). Task 3 chụp ảnh Simulator có tai thỏ (iPhone 15/16) để xem tận mắt.
4. **Simulator không gọi tới được Gateway**: CORS chặn origin `capacitor://localhost` (nguyên nhân dễ gặp nhất), ATS chặn http, hoặc sai địa chỉ `localhost`. Task 3 dựng Gateway PGlite trong cùng job với `CORS_ORIGIN` có `capacitor://localhost`, rồi kiểm màn tài khoản khách khởi động được.
5. **Lệch phiên bản Xcode/Capacitor trên runner** (runner đổi `macos-latest` sang Xcode mới, build vỡ), và **Service Worker lỗi trên scheme `capacitor://`** làm treo màn đầu. Task 3 ghim `macos-15` + `/Applications/Xcode_16.4.app`, đồng thời xem log/ảnh màn đầu.

---

## 5. Cấu trúc tệp (khi thực hiện, không phải trong PR này)

| Tệp | Vai trò | Task |
|---|---|---|
| `apps/host-shell/playwright.config.ts` | thêm project `iphone-webkit` | 1 |
| `.github/workflows/ios.yml` (mới) | build + chạy Simulator + chụp ảnh | 3 |
| `apps/host-shell/ios/**` (do `cap add ios` sinh) | dự án Xcode | 2 |
| `apps/host-shell/package.json` | `@capacitor/ios`, script `ios:sync` | 2 |
| `apps/host-shell/capacitor.config.ts` | khối `ios: {…}` | 2 |
| `apps/host-shell/scripts/check-ios-plist.mjs` (mới) + test | kiểm khóa `Info.plist` | 3 |
| `packages/native/src/{settings,audioEnv,reminders,identity,speech}.ts` + `test/*` | nhánh `'ios'` | 4, 6 |
| `apps/host-shell/ios/App/App/AppSettingsPlugin.swift` (mới) | mở Cài đặt | 4 |
| `packages/contracts/src/{db/schema.ts,api/chat-social.ts,api/feedback.ts}` | `platform` thêm `'ios'` | 5, 7 |
| `apps/gateway/drizzle/00xx_*.sql` (sinh) | nới CHECK `push_tokens_platform_ck` | 7 |
| `docs/van-hanh/IOS-THIET-LAP.md` (mới) | hướng dẫn việc tay của người dùng | 6, 7, 8 |

---

## Giai đoạn I: đồ án (0 đồng, Claude tự làm)

### Task 1: e2e WebKit với khung iPhone (chạy trên Windows)

**Ai làm:** Claude (phiên con `lam-tinh-nang`, Sonnet). **Cần người dùng:** không. Lần đầu tải WebKit của Playwright (~70 MB, nguồn chính thức của Playwright); chỉ nhắc trong nhật ký.

**Files:**
- Modify: `apps/host-shell/playwright.config.ts` (mảng `projects`, sửa chú thích dòng 11)
- Modify: `.github/workflows/ci.yml` (bước `npx playwright install --with-deps webkit` trong job e2e, **chỉ khi** chạy project mới trên CI)

**Interfaces:**
- Produces: project Playwright tên `iphone-webkit` dùng `devices['iPhone 15']` (bỏ `channel: 'chrome'`), `locale: 'vi-VN'`, `grepInvert: /@perf|@chromium-only/`.

- [ ] **Bước 1:** Thêm project `iphone-webkit`, chạy `pnpm --filter @vietlearning/host-shell e2e --project=iphone-webkit` (bản build trỏ đúng cổng Gateway như AGENTS.md mục 4).
- [ ] **Bước 2:** Ca nào đỏ vì WebKit không có API Chromium (micro giả, AudioWorklet giả, `--use-fake-device-for-media-stream`) thì gắn thẻ `@chromium-only` kèm chú thích lý do. Ca đỏ vì **lỗi thật của Safari** thì ghi vào nhật ký và mở việc sửa riêng, không gắn thẻ để né.
- [ ] **Bước 3:** Kiểm: `iphone-webkit` xanh với các ca còn lại. Hai project cũ vẫn xanh. `e2e/a11y.spec.ts` chạy cả trên WebKit.
- [ ] **Bước 4:** Commit `test(e2e): chạy e2e trên WebKit khung iPhone 15`.

**Xong khi:** có số ca WebKit xanh/tổng ghi trong nhật ký, kèm danh sách ca `@chromium-only` và lý do.

### Task 2: thêm nền tảng iOS vào host-shell (Capacitor 7)

**Ai làm:** Claude (`kien-truc` rà vì đụng native). **Cần người dùng:** không.

**Files:**
- Modify: `apps/host-shell/package.json`: thêm `@capacitor/ios` **cùng bản** với `@capacitor/core` (^7.6.x); script `"ios:sync": "vite build && cap sync ios"`.
- Modify: `apps/host-shell/capacitor.config.ts`: khối `ios: { contentInset: 'never', limitsNavigationsToAppBoundDomains: false }`. Không thêm `server.url`.
- Create: `apps/host-shell/ios/**` do `npx cap add ios` sinh (chạy trên runner macOS ở Task 3, hoặc chạy trên Windows rồi commit nếu CLI cho phép: **[?]** trên Windows CLI có thể bỏ qua `pod install`, chấp nhận vì CI sẽ chạy `pod install`).
- Modify: `.gitignore`: `apps/host-shell/ios/App/Pods/`, `apps/host-shell/ios/App/App/public/`, `apps/host-shell/ios/App/App/capacitor.config.json`, `*.xcuserstate`, `DerivedData/`.

- [ ] **Bước 1:** Kiểm từng plugin đang dùng có hỗ trợ iOS và CocoaPods với Capacitor 7 hay không: `@capacitor/{app,local-notifications,preferences,splash-screen}`, `@capacitor-community/text-to-speech` (đang ^6.1.0, **nghi ngờ nhất**), `@capgo/capacitor-social-login@7.19.0` (ghim vì giấy phép MIT), `@capawesome/capacitor-app-update` (chỉ Android, flavor apk). Ghi bảng kết quả vào nhật ký.
- [ ] **Bước 2:** Chọn **CocoaPods** (mặc định của Capacitor 7). Nếu Bước 1 thấy pod nào không còn tải được (R2: CocoaPods trunk chỉ đọc) thì chuyển sang SPM (`npx cap add ios --packagemanager SPM`).
- [ ] **Bước 3:** Sinh `ios/`, thêm `.gitignore`, commit `feat(host-shell): thêm nền tảng iOS (Capacitor 7)`.
- [ ] **Bước 4:** Kiểm trên Windows: `pnpm build`, `pnpm test`, `pnpm lint:boundaries`, `pnpm --filter @vietlearning/host-shell size` không đổi (gói web không đổi). Build APK Android không đổi.

**Xong khi:** Android/web không đổi và thư mục `ios/` có trong git. Việc build thật kiểm ở Task 3.

### Task 3: CI build Simulator, chạy app, chụp ảnh

**Ai làm:** Claude (`lam-tinh-nang`, `kien-truc` rà workflow). **Cần người dùng:** không (runner miễn phí cho repo công khai).

**Files:**
- Create: `.github/workflows/ios.yml`
- Create: `apps/host-shell/scripts/check-ios-plist.mjs` + `apps/host-shell/scripts/check-ios-plist.test.mjs` (chạy bằng `node --test` theo script `test` sẵn có)
- Modify: `apps/host-shell/ios/App/App/Info.plist`: `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`, `CFBundleDevelopmentRegion = vi`, `CFBundleLocalizations = [vi, en]`
- Create: `apps/host-shell/ios/App/App/en.lproj/InfoPlist.strings`
- Modify: cấu hình Debug: ngoại lệ ATS `NSAllowsLocalNetworking = true` (chỉ cho localhost), **không** dùng `NSAllowsArbitraryLoads`

**Interfaces:**
- Produces: `checkIosPlist(plistXml: string): string[]` trả danh sách khóa còn thiếu (rỗng = đạt). Danh sách bắt buộc là hằng `REQUIRED_PLIST_KEYS`.
- Produces: artifact CI `ios-simulator-screens` (PNG) và `ios-app-log.txt`.

- [ ] **Bước 1: test đỏ trước** cho `checkIosPlist`: plist thiếu `NSMicrophoneUsageDescription` → trả `['NSMicrophoneUsageDescription']`; plist đủ khóa → `[]`; khóa có mà chuỗi rỗng → coi như thiếu.
- [ ] **Bước 2:** Viết `check-ios-plist.mjs` (đọc XML bằng regex/DOMParser đơn giản, không thêm thư viện) cho test xanh; thêm các khóa vào `Info.plist` thật.
- [ ] **Bước 3:** Workflow `ios.yml`, trên `runs-on: macos-15`, trigger `workflow_dispatch` + `pull_request` với `paths: [apps/host-shell/**, packages/native/**, .github/workflows/ios.yml]`. Các bước:
  1. `corepack enable`, `corepack pnpm install --frozen-lockfile`
  2. chọn Xcode `sudo xcode-select -s /Applications/Xcode_16.4.app` (mặc định của image `macos-15` ngày 23/11/2026)
  3. dựng Gateway PGlite cổng 4000 nền (như e2e) với `CORS_ORIGIN=capacitor://localhost,http://localhost:4173`, rồi `VITE_GATEWAY_URL=http://localhost:4000 pnpm --filter @vietlearning/host-shell ios:sync`
  4. `node apps/host-shell/scripts/check-ios-plist.mjs` (đỏ thì dừng)
  5. `xcodebuild -workspace ios/App/App.xcworkspace -scheme App -sdk iphonesimulator -configuration Debug -derivedDataPath build CODE_SIGNING_ALLOWED=NO`
  6. `xcrun simctl boot "iPhone 16"` (hoặc máy có sẵn trên image), `simctl install`, `simctl launch vn.edu.uit.becutit`, chờ, `simctl io booted screenshot` cho các màn: trang đầu, Học, Hồ sơ, Bạn bè/Tin nhắn (đi bằng `simctl openurl` tới deep link nếu đã có scheme, không thì chụp màn đầu và tab bar)
  7. `xcrun simctl spawn booted log show --predicate 'process == "App"' --last 5m > ios-app-log.txt`; đỏ nếu log có `Terminating app` hoặc `This app has crashed`
  8. tải artifact; đặt `timeout-minutes: 40`, `concurrency` hủy lượt cũ.
- [ ] **Bước 4:** Chạy tay `workflow_dispatch` trên nhánh; xem ảnh: tab bar không bị thanh home che, chữ không bị tai thỏ che, khởi động được tài khoản khách (Gateway phản hồi).
- [ ] **Bước 5:** Commit `ci(ios): build Simulator, chạy và chụp màn hình`; chép 4 ảnh tốt nhất vào `docs/bao-cao/anh/ios/` cho báo cáo.
- [ ] **Bước 6 (kiểm R1 miễn phí):** thêm job phụ `xcode26` (`continue-on-error: true`, chạy tay) dùng `/Applications/Xcode_26.3.app` trên cùng `macos-15` để build Simulator. Kết quả ghi vào nhật ký: Capacitor 7 có build được bằng Xcode 26 hay không. Kết quả này quyết định Task 8 có phải nâng Capacitor 8 không.
- [ ] **Bước 7:** Thêm `capacitor://localhost` vào ví dụ `CORS_ORIGIN` trong `apps/gateway/.env.example` và vào tài liệu triển khai, kèm test Gateway: request có `Origin: capacitor://localhost` nhận header CORS khi origin này nằm trong danh sách.

**Xong khi:** workflow xanh 2 lần liên tiếp; có ảnh trong artifact và trong `docs/`; workflow Android/web không bị chậm thêm.

### Task 4: `packages/native` nhận biết iOS

**Ai làm:** Claude (`lam-tinh-nang`). **Cần người dùng:** không.

**Files:**
- Modify: `packages/native/src/settings.ts`: `canOpenAppSettings()` trả true cho `'android' | 'ios'`
- Create: `apps/host-shell/ios/App/App/AppSettingsPlugin.swift` (plugin `AppSettings`, phương thức `open`, mở `UIApplication.openSettingsURLString`) và đăng ký plugin theo cách Capacitor 7 dùng cho plugin cục bộ (`CAPBridgedPlugin` + đăng ký trong `MainViewController`/`capacitor.config` `packageClassList`; **[?]** kiểm cách đăng ký lúc làm)
- Modify: `packages/native/src/apkUpdater.ts`: bảo đảm no-op ngoài Android (test chứng minh)
- Modify: `packages/native/src/reminders.ts`, `speech.ts`: xác nhận nhánh "native" dùng `isNativePlatform()` nên đã chạy cho iOS; thêm test cho `'ios'`
- Keep: `audioEnv.ts` giữ bản WEB cho iOS (ghi rõ trong chú thích là cố ý: iOS không cho đọc công tắc im lặng bằng API công khai)
- Test: `packages/native/test/*.test.mjs` (giả `Capacitor.getPlatform()` trả `'ios'`)

- [ ] **Bước 1: test đỏ:** với nền tảng `'ios'`: `canOpenAppSettings() === true`; `getLocalReminders().supported() === true`; `getAudioEnv().isSilent()` → `false`; ApkUpdater báo không hỗ trợ.
- [ ] **Bước 2:** Sửa mã cho test xanh; viết plugin Swift.
- [ ] **Bước 3:** Kiểm: `pnpm --filter @vietlearning/native test`, `pnpm build`, `lint:boundaries`; chạy lại workflow `ios.yml` (biên dịch được Swift).
- [ ] **Bước 4:** Commit `feat(native): nhánh iOS cho mở Cài đặt, nhắc học, cập nhật`.

**Xong khi:** test xanh và workflow iOS xanh. **Chưa kiểm được:** nút "Mở Cài đặt" chạy thật (Simulator có app Cài đặt; nếu muốn thì chụp ảnh sau khi `simctl openurl app-settings:`).

### Task 5: contract nhận `platform: 'ios'` ở góp ý

**Ai làm:** Claude (`sua-nho`). **Cần người dùng:** không. Không đổi DB (`context` là JSON).

**Files:** `packages/contracts/src/api/feedback.ts` (schema context), `packages/contracts/src/db/schema.ts:597` (`'android' | 'web' | 'ios'`), nơi host dựng context (tìm `platform:` trong `apps/host-shell/src`), trang quản trị hiển thị nhãn iOS (`apps/admin`).

- [ ] Test đỏ: schema chấp nhận `'ios'`, từ chối `'windows'` → sửa → test contracts, gateway và admin xanh → commit `feat(contracts): góp ý ghi nền tảng iOS`.

**Xong khi:** góp ý gửi từ Simulator hiện nhãn iOS trong trang quản trị (kiểm bằng test Gateway; trên Simulator nếu có thời gian).

> **Hết Giai đoạn I.** Báo cáo theo mẫu của AGENTS.md mục 6. Dán mục 9 vào báo cáo đồ án.

---

## Giai đoạn II: bản mở rộng (cần tài khoản Apple trả phí; CHỈ làm khi người dùng đồng ý)

### Task 6: Google Sign-In trên iOS

**Ai làm:** người dùng tạo OAuth client iOS (mục 8, việc U3); Claude làm phần mã. **`kien-truc` rà** (auth).

**Files:** `packages/native/src/identity.ts` (`configureGoogleIdentity({ webClientId, iosClientId })`; trên iOS truyền `iOSClientId`), `apps/host-shell/src/account/*` (đọc biến build `VITE_GOOGLE_IOS_CLIENT_ID`), `Info.plist` `CFBundleURLTypes` (sinh từ biến build trong workflow, không viết cứng nếu repo không muốn lộ, dù client ID không phải bí mật), Gateway: danh sách `aud` được chấp nhận (`GOOGLE_CLIENT_IDS` gồm cả iOS client ID).

- [ ] Test đỏ ở `native` (iOS thiếu `iosClientId` → `isGoogleSignInAvailable() === false`) và ở Gateway (token có `aud` = iOS client ID được chấp nhận, `aud` lạ bị từ chối) → sửa → xanh → commit.

**Xong khi:** đăng nhập Google chạy trên Simulator (Simulator có Safari để đăng nhập Google), có ảnh làm bằng chứng.

### Task 7: thông báo đẩy iOS (APNs qua FCM)

**Ai làm:** người dùng làm U1, U4, U5; Claude làm mã. **`kien-truc` bắt buộc** (DB + push). Không kiểm được trên Simulator miễn phí ở mức đầy đủ; cần TestFlight + iPhone thật.

**Files:**
- `packages/contracts/src/api/chat-social.ts:302`: `platform: z.enum(['android','ios'])`
- `packages/contracts/src/db/schema.ts:1073,1081`: kiểu `'android' | 'ios'`, CHECK `IN ('android','ios')`, rồi `pnpm --filter @vietlearning/gateway db:generate --name push_ios`
- `apps/gateway/src/services/push/payload.ts`: khối `apns` (`aps.alert`, `thread-id` theo cuộc trò chuyện thay cho `collapse_key`, `apns-priority: 10` cho gọi, `apns-expiration` 30 giây cho gọi); FCM HTTP v1 nhận chung một request
- App: chọn **`@capacitor-firebase/messaging`** (trả token FCM trên cả hai nền tảng; kiểm giấy phép và số tải trước khi cài), **hoặc** giữ `@capacitor/push-notifications` + đổi token trong `AppDelegate.swift`. **Đề xuất:** `@capacitor-firebase/messaging` vì Gateway chỉ nói FCM và không phải viết Swift. Khi làm, so sánh với nhánh push native Android (Task 11 của dự án 4) để dùng chung một bridge `packages/native/src/push.ts`.
- Xcode: capability Push Notifications + Background Modes "Remote notifications"; `GoogleService-Info.plist` lấy từ secret CI.

- [ ] Test đỏ: contract nhận `'ios'`; migration nới CHECK (test PGlite chèn token `ios` được, `web` bị từ chối); payload iOS có `apns.payload.aps` đúng theo `show_push_preview`.
- [ ] Sửa → xanh → `kien-truc` rà → commit.

**Xong khi:** gửi thử từ Gateway tới iPhone TestFlight hiện "Tin nhắn mới từ …"; chạm vào mở đúng cuộc trò chuyện.

### Task 8: ký app, TestFlight, Xcode 26

**Ai làm:** người dùng làm U1, U2, U6; Claude làm workflow. **Opus/`kien-truc`** quyết định nâng Capacitor 8 hay không (R1).

- [ ] Thử build Capacitor 7 bằng Xcode 26 trên `macos-26`. Nếu đỏ hoặc có cảnh báo không chấp nhận được thì lập **kế hoạch riêng** nâng Capacitor 8 cho cả Android lẫn iOS (Node 22, plugin 8.x, iOS 15).
- [ ] Workflow `ios-release.yml` (`workflow_dispatch`): nhập chứng chỉ phân phối + hồ sơ từ GitHub Secrets vào keychain tạm, `xcodebuild archive` + `-exportArchive`, tải lên TestFlight bằng **khóa API App Store Connect** (secret). Không lưu khóa trong log.
- [ ] Viết `docs/van-hanh/IOS-THIET-LAP.md` hướng dẫn từng việc U1–U6.

**Xong khi:** có bản TestFlight cài được trên iPhone của nhóm.

### Task 9 (sau cùng, tùy chọn): gọi khi app chạy nền trên iOS
CallKit + PushKit VoIP + `UIBackgroundModes: [audio, voip]`. **Không làm trong đồ án.** Mỗi VoIP push phải báo cho CallKit, nên cần plugin native riêng và kiểm trên máy thật; trước khi làm phải có spec riêng (brainstorming).

---

## 6. Rủi ro

| # | Rủi ro | Ảnh hưởng | Giảm thiểu |
|---|---|---|---|
| R1 | Từ 28/04/2026, App Store bắt dùng Xcode 26 (XM), trong khi Capacitor 7 chỉ cam kết Xcode 16 | TestFlight bị chặn | Thử sớm miễn phí ở Task 3, Bước 6; nếu đỏ thì Task 8 nâng Capacitor 8 (kế hoạch riêng) |
| R2 | CocoaPods trunk chỉ đọc [?] | Pod mới không cập nhật | Chuyển SPM (Task 2, Bước 2) |
| R3 | `@capacitor-community/text-to-speech` ^6 không hợp với Capacitor 7 trên iOS | Build iOS vỡ | Nâng bản plugin hỗ trợ Capacitor 7, hoặc trên iOS dùng `speechSynthesis` của WKWebView (iOS có sẵn) |
| R4 | Runner `macos-*` đổi image hay bỏ Xcode 16 (image `macos-26` đã không còn Xcode 16) | CI đỏ bất chợt | Ghim `macos-15` + `Xcode_16.4.app`; workflow riêng, không chặn CI chính; khi `macos-15` bị gỡ thì phải chuyển sang Xcode 26 (gắn với R1) |
| R7 | Origin `capacitor://localhost` không có trong `CORS_ORIGIN` | App iOS không gọi được Gateway | Task 3, Bước 7; ghi vào tài liệu triển khai |
| R5 | Không có iPhone, nên lỗi riêng thiết bị thật (camera, chất lượng micro, WebRTC qua 4G) không thấy được | Lỗi lọt ra | Ghi rõ "chưa kiểm" trong báo cáo; khi có tài khoản thì thử qua TestFlight |
| R6 | Lộ khóa (APNs, chứng chỉ) vì repo công khai | Bảo mật | Chỉ dùng GitHub Secrets; `.gitignore` đã chặn plist Firebase |

## 7. Giới hạn kiểm thử khi không có Mac/iPhone (ghi thẳng vào báo cáo)

| Kiểm được (0 đ) | Không kiểm được |
|---|---|
| Giao diện, luồng chính trên WebKit (Task 1) | Safari thật trên iPhone (WebKit của Playwright gần giống nhưng không y hệt) |
| App iOS biên dịch, khởi động, không sập, bố cục tai thỏ (Task 3) | Camera và micro thật, chất lượng chấm phát âm trên mic iPhone |
| Khóa quyền trong `Info.plist` (Task 3) | Hộp thoại quyền thật và hành vi hỏi lại |
| Nhánh `'ios'` trong `packages/native` (Task 4) | Push APNs, TestFlight, gọi WebRTC qua mạng di động, gọi khi app chạy nền |

## 8. Việc chỉ người dùng làm được (tách riêng)

| # | Việc | Khi nào | Chi phí |
|---|---|---|---|
| U0 | **Quyết định** chọn phương án nào (mục 10) | Bây giờ | — |
| U1 | Tạo/đăng ký Apple ID cho Apple Developer Program (bật xác minh 2 bước). **Hoặc** nhờ giảng viên/khoa hỏi **trường** xin chương trình miễn phí (trường đăng ký với tư cách pháp nhân, rồi mời sinh viên vào nhóm) | Giai đoạn II | 99 USD/năm hoặc 0 đ qua trường |
| U2 | Thanh toán (Claude không nhập thẻ) | Giai đoạn II | 99 USD |
| U3 | Tạo OAuth client **iOS** trong Google Cloud `be-cu-tit` (bundle `vn.edu.uit.becutit`) | Task 6 | 0 đ |
| U4 | Tạo khóa **APNs `.p8`** trong Apple Developer, ghi Key ID + Team ID, tải lên Firebase › Cloud Messaging. **Không** gửi tệp qua chat | Task 7 | 0 đ |
| U5 | Thêm app iOS vào Firebase `be-cu-tit`, tải `GoogleService-Info.plist` và đặt vào GitHub Secret | Task 7 | 0 đ |
| U6 | Tạo khóa API App Store Connect, chứng chỉ phân phối, hồ sơ ký và đặt vào GitHub Secrets | Task 8 | 0 đ |
| U7 | (tùy chọn) mượn iPhone để thử TestFlight hoặc Sideloadly (phương án C, nên dùng Apple ID phụ) | Bất kỳ | 0 đ |

Claude có thể **hướng dẫn từng bước trong trình duyệt**, nhưng không nhập mật khẩu hay thông tin thẻ và không chấp nhận điều khoản thay người dùng.

## 9. Đoạn "Hướng mở rộng" để dán vào báo cáo

> **Hướng mở rộng: nền tảng iOS.** Ứng dụng dùng Capacitor nên **cùng một mã nguồn web** (React + các micro-frontend ghép lúc build) đóng gói được cho cả Android và iOS. Phần riêng của iOS chỉ gồm dự án Xcode do Capacitor sinh ra, các khóa mô tả quyền trong `Info.plist` và vài plugin nhỏ (mở Cài đặt, đăng nhập Google bằng iOS client ID). Trong khuôn khổ đồ án, nhóm không có máy Mac, iPhone hay tài khoản Apple Developer (99 USD/năm). Vì vậy nhóm kiểm chứng ở mức 0 đồng: (1) người dùng iPhone dùng được ngay bản web cài vào Màn hình chính (PWA); (2) chạy bộ kiểm thử tự động trên nhân WebKit của Safari với khung iPhone; (3) build ứng dụng iOS trên máy macOS miễn phí của GitHub Actions và chạy trên iPhone ảo (iOS Simulator) để chụp màn hình. Hướng tiếp theo khi có tài khoản Apple (hoặc khi trường được Apple miễn phí): phát hành thử qua TestFlight, thông báo đẩy qua APNs (dùng lại Firebase Cloud Messaging sẵn có ở Gateway, chỉ mở rộng loại thiết bị), và cuộc gọi khi ứng dụng chạy nền bằng CallKit/PushKit. Nhóm cân nhắc React Native nhưng không chọn, vì cách đó phải viết lại toàn bộ giao diện mà vẫn cần Xcode để build iOS.

## 10. Điểm cần người dùng quyết

> **Đã chốt 02/12/2026 (phiên điều phối, theo đề xuất):** (1) đồ án dừng ở **A + B, 0 đồng**; (2) nhờ giảng viên hỏi UIT xin Apple miễn phí là **tùy chọn, người dùng tự làm**; (3) **chưa làm Task 1–5**, chờ Dự án 4 xong rồi mới mở phiên con.

1. **Đồ án dừng ở A + B (0 đồng), hay trả 99 USD để có TestFlight/push?** Đề xuất: **A + B**. Đủ chứng minh, không tốn tiền, không phải tạo tài khoản.
2. **Có nhờ giảng viên hỏi trường (UIT) xin Apple miễn phí cho bản mở rộng không?** Đề xuất: hỏi, vì không tốn gì; nếu được thì Giai đoạn II gần như 0 đồng.
3. **Làm Task 1–5 ngay bây giờ (mỗi task một PR qua phiên con), hay chỉ ghi kế hoạch vào báo cáo?** Đề xuất: làm **Task 1 và Task 3** trước (Task 3 kéo theo Task 2), vì ảnh iOS Simulator là bằng chứng mạnh cho báo cáo; Task 4–5 làm nếu còn thời gian.
