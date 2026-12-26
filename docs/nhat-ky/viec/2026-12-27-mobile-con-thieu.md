# Đối chiếu React Native với web điện thoại

Ngày 27/12/2026 · Phiên Codex · Công việc #412, PR #413.

## Rà theo route và thao tác

Đọc bảng route của Host, các màn MFE tương ứng, lối vào trong `apps/mobile/App.tsx` và bảng `moreRoutes`. Bảng gồm route chính, route có tham số, đường dẫn cũ và các thao tác nằm trong màn.

| Web điện thoại | React Native sau lượt này |
| --- | --- |
| Học `/`, `/bai-hoc/:lessonId`, `/kiem-tra/:unitId`, `/on-tap` | Có các màn chính. Thêm lối **Thêm** tới tiến độ, xếp lớp và thành tích, số phiên học theo tuần, mục tiêu 5/10/15/20 phút và vòng tiến độ theo thời gian học thật. Thêm nhắc học cục bộ Android/iOS, đặt lịch trước 7 ngày trong khung 07:00–21:59, bỏ lịch hôm nay nếu đạt mục tiêu. Màn kiểm tra vượt unit thuộc phiên song song. |
| `/tien-do`, `/on-tap/nhiem-vu` | Tiến độ và màn ôn nhiệm vụ có sẵn. Thêm bảng nhiệm vụ và lối vào ở bản Android/iOS debug, tương ứng phần xem trước sau cờ web. Dùng tiến độ và lượt ôn lưu trên thiết bị. |
| `/luyen-tap-chung`, `/luyen-tap`, `/ghep-cau`, `/phat-am`, `/phong-thanh`, `/phuong-ngu`, `/xung-ho`, `/van-hoa` | Đều có màn native. `/kham-pha` chuyển tới Luyện tập như web. |
| `/hoi-thoai`, `/nhap-vai`, `/goi-thoai` | Có hội thoại, nhập vai, gọi thoại/video. Nối ảnh chụp vào hội thoại và thêm công cụ Camera từ vựng trong tab Cu Tít, mở camera/chọn ảnh sau khi đồng ý, nhận diện qua Gateway, nghe và lưu thẻ ôn. `/camera` vẫn chuyển về tab Cu Tít như web. Cần máy và Gateway có nhà cung cấp để nghiệm thu AI/gọi Live thật. |
| `/ban-be`, `/ban-be/tim`, `/moi/*`, `/tin-nhan/*`, `/goi/:callId` | Có kết bạn, lời mời, hộp thư, nhóm, chat và gọi. Nối nhận liên kết `becutit://chat/…`, `becutit://call/…` và `becutit://moi/…` khi mở app hoặc app đang chạy. Màn nhập mã mời thuộc phiên song song. Còn thông báo tin nhắn/cuộc gọi ở nền và khi app đã tắt như bản Capacitor, cần cấu hình FCM/APNs. Mở liên kết HTTPS thẳng vào APK/app cần xác minh miền và cấu hình phát hành. |
| `/ho-so`, `/ho-so/ten-hien-thi`, `/ho-so/nhan-vat`, `/bat-dau` | Có hồ sơ, avatar, xếp lớp. Tên hiển thị thuộc phiên song song. |
| `/dang-nhap`, `/cai-dat`, `/cai-dat/:nhom`, `/tai-khoan-bi-khoa` | Có khách, mật khẩu, khôi phục, các nhóm cài đặt và trang bị khóa. Đăng xuất thông thường gửi hàng đợi trước, lưu yêu cầu khi chờ mạng và cho hủy. Trang khóa kiểm tra lại bằng đồng bộ và giữ tiến độ cục bộ khi đăng xuất. `/tuy-chinh` chuyển tới Cài đặt. Còn đăng nhập Google native, cần OAuth client và tài khoản thử. Gắn email, OTP và khôi phục cần nhà cung cấp email để nghiệm thu đầu cuối. |
| `/xoa-tai-khoan`, `/quyen-rieng-tu`, Cài đặt › Quyền riêng tư | Trang công khai web chỉ hướng dẫn, còn thao tác của web nằm trong Cài đặt. RN giữ hướng dẫn và có thao tác trực tiếp ở route được yêu cầu. Tài khoản có chế độ chờ 30 ngày và xóa ngay. Khách chỉ xóa ngay. Xác nhận xóa ngay bằng tên đăng nhập hoặc từ xác nhận theo trạng thái phiên. Gọi `DELETE /v1/me` qua client dùng chung, sau đó dọn phiên Keystore/Keychain, dữ liệu học, hàng đợi, tùy chọn gắn với hồ sơ, lịch nhắc, tệp tạm và bản xuất riêng của app. Máy chưa có phiên chỉ dọn cục bộ, không tạo khách. Nếu ứng dụng tắt sau khi phiên đã bị xóa, lần mở sau tiếp tục dọn dữ liệu còn lại. |
| Tải dữ liệu ở Quyền riêng tư, Tài khoản và Tài khoản bị khóa | Tải nguyên tệp JSON bằng native, giữ Bearer trong yêu cầu đến Gateway và thử lại một lần khi 401. Android truyền bằng `content://`, iOS chia sẻ URL tệp. JS nhận mã tệp, Android/iOS không nhét nội dung vào bảng chia sẻ. |
| `/tro-giup`, `/huong-dan`, `/dieu-khoan`, `/tinh-trang`, `/gop-y`, `/gop-y/cua-toi` | Có route. Bản sửa nội dung hoặc thao tác ở `HelpPages.tsx` và `FeedbackPages.tsx` do phiên song song phụ trách. |

## Đối chiếu giao diện theo mã nguồn

| Mẫu web | App điện thoại |
| --- | --- |
| Cài đặt tài khoản có bước xác nhận và nhánh xóa ngay hoặc chờ | Route Xóa tài khoản dùng khung chi tiết, nút xác nhận và trường nhập riêng. |
| Camera từ vựng là hộp thoại ở tab Cu Tít | Mở công cụ dạng modal, giữ phiên hội thoại khi đóng. Dùng bộ chọn/chụp ảnh của hệ điều hành. |
| Học có vòng mục tiêu, mục Thêm, tuần học và nhắc học | Nối vòng mục tiêu và danh sách tới dữ liệu cục bộ, dùng thành phần nút, radio và thẻ có sẵn. |

## Kiểm tra

- `npx tsc --noEmit -p .` tại `apps/mobile`: đạt.
- `npx jest` tại `apps/mobile`: 74/74 test, 7/7 bộ. Có ca thử lại Bearer khi 401, không tạo khách để xuất, hủy chia sẻ khi đang dọn, giữ dữ liệu khi API xóa lỗi, hủy yêu cầu đăng xuất chờ mạng và kiểm liên kết.
- `gradlew.bat :app:compileDebugKotlin` tại `apps/mobile/android` với Microsoft JDK 21: `BUILD SUCCESSFUL`. Có cảnh báo Gradle/KSP của dự án.
- `git diff --check` đạt. Chỉ sửa `apps/mobile` và nhật ký này, giữ nguyên scripts và các tệp phiên song song.
- Windows kiểm được phần Android và logic dùng chung. Chưa dựng iOS bằng Xcode, chưa thử bảng chia sẻ và lịch nhắc trên thiết bị, chưa so ảnh 390×844 với web, chưa gọi API xóa bằng tài khoản thật.
