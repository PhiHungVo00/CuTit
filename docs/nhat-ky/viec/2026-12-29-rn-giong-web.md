# 29/12/2026 · App React Native: đưa các màn về giống web (#520)

- **Phiên:** Claude (kênh đồ-án-mobile). Chủ dự án giao dev tiếp phần dở; màn app giống web thì tự so, tự duyệt. Nhánh `claude/rn-giong-web-20261229`, PR #521 vào `claude/rn-hoan-thien-20261229`, không vào `main`.
- **Phạm vi:** chỉ màn, kiểu và chữ ở `apps/mobile`. Không đổi web cho khớp app.
- **Cách so:** workflow `so-man-hinh-rn.yml` dựng web và APK debug từ cùng commit, cùng Gateway thử, cùng tài khoản thử, rồi in ảnh hai bên ra log (`ANH <tên> <base64>`). Chữ tiếng Việt của app được so tự động với chữ trên web; phần không chụp được thì đọc mã hai bên.

## Đã sửa

| Chỗ | Trước | Giờ, như web |
|---|---|---|
| Lần mở đầu | Bong bóng, rồi màn chào, rồi hướng dẫn | Màn chào, hướng dẫn tô sáng từng mục, rồi bong bóng; từ lần mở sau nhắc một lần mỗi ngày |
| Trang Học | Bấm bài còn khóa không có hộp giải thích, không tự cuộn tới bài đang học | Hộp "học sớm", bảng chọn chương, tự cuộn tới bài đang học |
| Mục tiêu và nhắc học | Trang riêng | Bảng nổi trên lộ trình, nút quay lại về bảng Thêm |
| Báo trạng thái | Thiếu | Dải mất mạng, dải đăng xuất / gộp / xóa tài khoản, hộp tài khoản bị khóa, màn "có lỗi, thử lại" |
| Hộp hỏi trên Android | Hộp của hệ điều hành | Hộp trong app theo kiểu web (iOS vẫn dùng hộp hệ thống) |
| Đăng nhập | Ở lại thẻ phiên | Xong thì về Hồ sơ; mã khôi phục hiện riêng |
| Tin nhắn | Còn cổng hỏi tuổi cũ | Bỏ như web |
| Chữ | Câu lỗi, câu báo khi gọi, nhập vai, ghi âm, tên giọng đọc viết riêng | Dùng đúng câu của web |

| Gọi Cu Tít theo lượt | Màn gọi đơn giản, tắt gọi trực tiếp thì không vào được | Có màn chờ, phụ đề, gõ thay nói, camera, đổi camera, nghe lại chậm và tổng kết; quản trị tắt gọi trực tiếp thì tự về gọi theo lượt |
| Đồng ý dịch vụ AI | Vào thẳng micro, ảnh, cuộc gọi | Hỏi một lần cho giọng nói và camera, lưu trên máy, hỏi lại khi đổi phiên bản dịch vụ như web |
| Tổng kết chat, nhập vai, cuộc gọi | Chỉ có chữ | Thẻ tổng kết, thêm lỗi sai và từ mới vào ôn tập, cùng khóa thẻ như web |
| Góp ý | Không đính kèm được | Đính kèm tối đa 3 ảnh và 1 video 60 giây (bộ chọn video do nhánh nền thêm), có thanh tiến độ, hạn tải lên 5 phút như web |
| Nút nghe dưới câu của Cu Tít, ở Luyện câu, Ghép câu | Hai nút chữ "Nghe", "Nghe chậm" | Nút loa và 0.75×, nút 🐢 như web |
| Phương ngữ (#517) | Thiếu bản thu thì đọc bằng giọng khác | Báo ngay dưới từ, không thay giọng khác |
| Thử thách 1–1 (#493) | Thiếu thanh tiến độ, thẻ kết quả | Có như web |
| Trang do quản trị soạn | 5 trang dùng chữ có sẵn trong app | Dùng bản quản trị đã phát hành |
| Kiểu chữ, khung | Chữ nghiêng rơi về phông máy, viền ô nhập, chấm chọn, khung chat Nhập vai, giờ 12 tiếng, tên thứ | Theo web |

## Danh sách màn và cách so

So bằng ảnh, lượt đầu ở commit `d98e3ae0` (143 ảnh web, 195 ảnh app), so lại ở `f5ed9020`, `e8be3de9` và `c4e481fd` (lượt cuối 0 lỗi):

- **Học:** trang Học, chọn chương, Vượt cấp, bảng Thêm, mục tiêu và nhắc học, các câu của bài đầu (chọn đáp án, thẻ dạy chữ, luyện thanh).
- **Luyện tập:** Luyện tập, Ôn tập (trống và có thẻ), Luyện câu, Ghép câu, Phát âm, Phòng thanh, Phương ngữ, Xưng hô, Văn hóa, Nhập vai, chính tả.
- **Cu Tít:** chat, lịch sử, camera từ vựng.
- **Bạn bè:** Bạn bè, Tìm bạn, Mã mời, Tổ chức, sự kiện nhóm.
- **Hồ sơ, Cài đặt:** Hồ sơ, tên hiển thị, nhân vật, tiến độ, chăm chỉ và XP, 7 trang cài đặt, quyền riêng tư, xóa tài khoản, trợ giúp, hướng dẫn, góp ý, góp ý của tôi, tình trạng, điều khoản.
- **Đăng nhập:** đăng nhập, đăng ký, quên mật khẩu, bắt đầu.
- **Tiếng Anh:** 5 trang chính và Cài đặt.

Cũng so bằng ảnh: bốn màn cuộc gọi Cu Tít (hỏi đồng ý, chờ, đang gọi, tổng kết), thẻ gia sư, thi đua bạn bè, màn còn câu chưa làm, tổng kết bài.

So bằng mã: hộp thư, chat bạn bè, chat nhóm (web thử không tải được dữ liệu), kết quả bài nói, các hộp báo trạng thái. Không màn nào của web bị thiếu ở app.

## Công tắc và nội dung từ trang quản trị

App đọc cùng cấu hình qua Gateway như web: tắt tính năng, hạn mức, bảo trì, bài đã phát hành, thông báo. Không thấy chỗ thiếu ở trang quản trị cho phần này. Hai chỗ app chưa theo đã sửa: 5 trang nội dung và cuộc gọi khi tắt gọi trực tiếp.

## Khác web có chủ ý

- iOS dùng hộp thoại hệ thống, chụp ảnh dùng app camera của máy, quyền micro và camera có nút mở Cài đặt của máy.
- Diều giấy ở màn tổng kết chỉ bay vào, không có cảnh mặt trời mọc.
- Lỗi phát tiếng hiện thành hộp báo thay vì dòng chữ trong trang.
- Các mục "Debug QA" ở Hồ sơ chỉ có ở bản debug.
- Đăng nhập có thêm nút Quay lại và lối vào Mã khôi phục; Camera từ vựng là trang riêng; thẻ Văn hóa có thêm nút Nghe.
- Cu Tít trong app đọc bằng giọng của máy trước, web đọc bằng giọng máy chủ trước.
- Phiên bản ở Cài đặt lấy từ bản cài. Lịch sử trò chuyện có thêm câu nhắc đăng xuất sẽ xóa lịch sử trên máy.
- Trả lời sai thì app tô xanh cả đáp án đúng; web đánh dấu trong mã nhưng chưa tô màu.

## Còn lại

- Phần bài học (#545) đã nằm trong #525. Kết quả bài nói chưa so bằng ảnh vì máy ảo không đọc được câu.
- Góp ý trên iOS chưa gửi được (đã khóa từ trước), nên chưa có ảnh và video ở đó.
- Mất mạng giữa cuộc gọi trực tiếp thì cuộc gọi theo lượt mở mới, không mang theo lời thoại cũ.
- Vạch mức tiếng khi gọi theo lượt là hiệu ứng, chưa theo độ to thật.
- `MainApplication.kt` có thêm phần đăng ký chữ nghiêng (mảng lõi lưu ý khi gộp). iOS chưa có, chữ nghiêng vẫn đứng.

## Bước tiếp

1. Lượt chụp `552f0efd` (#550) không lỗi: nút cuối bài, bảng chương, lịch sử trò chuyện khớp web. Phần so màn xong.
2. Gộp #550 vào nhánh của #525 (#521 đã nằm trong đó), rồi theo bàn giao của nhánh lõi.
3. Không gộp vào `main` khi chủ dự án chưa đồng ý.
4. Khi màn Bạn bè đổi thiết kế trên web, so lại màn đó ở app.

## Kiểm và lưu ý

- Xem lại: chạy workflow `So màn hình RN với web` trên nhánh, ảnh nằm trong log của hai job `app` và `web`.
- `c4e481fd` (đủ phần bài học): Android giả lập, iPhone giả lập, cài đè, E2E web đều đạt. `5c66c391` (thêm nút cuối bài): Android giả lập gồm cả cuộc gọi, cài đè, E2E web đạt; iPhone giả lập chưa chạy xong lúc ghi, khác bản trước ba dòng kiểu.
- Chưa thử trên điện thoại thật. iOS chưa so bằng ảnh. Cuộc gọi, micro và camera mới có bài kiểm thử tự động, chưa nói chuyện thật với AI.
- Micro ảo của máy ảo Android hay lỗi, nên câu luyện nói phải bỏ qua khi chụp.
