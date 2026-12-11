# iOS: thiết lập và việc phải làm trên Mac / tài khoản Apple

Trạng thái: đã có dự án Xcode `apps/host-shell/ios/` (Capacitor 7, bundle `vn.edu.uit.becutit`), quyền camera/micro/ảnh trong `Info.plist`, workflow `.github/workflows/ios.yml` build cho iPhone ảo. **Chưa chạy lần nào trên macOS thật** (dự án sinh trên Linux). Kế hoạch gốc: `docs/superpowers/plans/2026-12-02-mo-rong-ios.md`.

## Đã làm sẵn (không cần Mac)
- `cap add ios`, `Info.plist` có `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription` (tiếng Việt), ATS chỉ cho http tới localhost, `arm64`.
- Script `check-ios-plist.mjs` (có test) chặn thiếu khóa quyền.
- Kênh cập nhật trên iOS = `web` (iOS cấm tự tải bản cài).
- CI `iOS Simulator`: build không ký, chạy trên iPhone 16 ảo, chụp ảnh, báo đỏ nếu app sập. Chạy tay: Actions → iOS Simulator → Run workflow (ô Xcode: `16.4`, hoặc `26.3` để thử yêu cầu App Store; bản 26.x không làm PR đỏ).
- Gateway phải cho origin `capacitor://localhost`: đặt `CORS_ORIGIN=...,capacitor://localhost` trên máy chủ thật (Azure) trước khi thử app iOS với Gateway thật.

## Việc cần làm 0 đồng, nếu có Mac
1. `pnpm install`, `pnpm --filter @vietlearning/host-shell ios:sync` (cần Xcode 16.4+, CocoaPods), rồi `ios:open`.
2. Trong Xcode: chọn iPhone ảo, Run. Thử bấm micro/camera, xem tai thỏ/thanh home che nút không.
3. Nếu build lỗi pod (`text-to-speech` ^6 với Capacitor 7 là nghi ngờ nhất): báo lại, hoặc xem log job CI.
4. (Tùy chọn) thêm `vi.lproj/en.lproj/InfoPlist.strings` vào target Xcode để mô tả quyền theo ngôn ngữ máy.

## Việc cần tài khoản Apple Developer (99 USD/năm, hoặc 0 đ nếu trường xin miễn phí)
| # | Việc | Để làm gì |
|---|---|---|
| U1 | Đăng ký Apple Developer Program (Apple ID bật 2 bước) | Mọi thứ bên dưới |
| U2 | Thanh toán / hoặc nhờ trường (pháp nhân) xin miễn phí rồi mời vào nhóm | Mở khóa Push, TestFlight |
| U3 | Tạo OAuth client loại iOS (bundle `vn.edu.uit.becutit`) trong Google Cloud, rồi thêm `iOSClientId` + URL scheme đảo ngược | Đăng nhập Google trên iOS (chưa làm mã) |
| U4 | Tạo khóa APNs `.p8`, tải lên Firebase → Cloud Messaging (không gửi file qua chat) | Thông báo đẩy |
| U5 | Thêm app iOS vào Firebase `be-cu-tit`, tải `GoogleService-Info.plist` → GitHub Secret | Push/FCM |
| U6 | Khóa API App Store Connect, chứng chỉ phân phối, provisioning profile → GitHub Secrets | Ký + TestFlight |
| U7 | Bật capability **Push Notifications** và **Background Modes → Remote notifications** trong Xcode | Push |

Lưu ý khi làm giai đoạn trả phí:
- App Store/TestFlight bắt build bằng Xcode 26+ từ 28/04/2026. Chạy job CI với Xcode `26.3` để biết Capacitor 7 còn build được không; nếu không thì phải nâng Capacitor 8 cho cả Android lẫn iOS.
- Push iOS cần đổi contract: `push_tokens.platform` và `PushTokenSchema` hiện chỉ nhận `android` (cần migration). Token APNs khác token FCM: dùng `@capacitor-firebase/messaging` hoặc đổi token trong AppDelegate. `push.ts` và `call.ts` hiện chỉ bật trên Android nên iOS tự rơi về "không hỗ trợ", không sập.
- **Cuộc gọi khi app đóng/nền trên iOS** cần CallKit + PushKit (VoIP) và plugin Swift riêng; mỗi VoIP push bắt buộc báo CallKit. Cần spec riêng, và máy iPhone thật. Chưa làm.
- Không bao giờ commit `.p8`, `.p12`, `.mobileprovision`, `GoogleService-Info.plist` (đã thêm vào `.gitignore`).
