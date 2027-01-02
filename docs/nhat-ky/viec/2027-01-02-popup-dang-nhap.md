# Đổi thông báo tài khoản trên app React Native sang hộp thoại

- **Ngày:** 2027-01-02
- **Người thực hiện:** Antigravity (Gemini Helium)
- **Phạm vi:** Chỉ `apps/mobile`, không đụng web.

## Đã làm gì
- Chuyển 3 thông báo tài khoản (`signedOut`, `mergedElsewhere`, `accountDeleted`) từ dải banner đầu màn sang hộp thoại dùng chung `UpdateDialog` + `UpdateAction` từ `../update/UpdateDialog`, cùng kiểu với nhánh `accountLocked` hiện có (`mood="buon"`, `testID="account-notice"`).
- Giữ nguyên nội dung câu chữ và hành vi:
  - `signedOut` và `mergedElsewhere`: nút phụ `Đã hiểu` (`dismiss`), nút chính `Đăng nhập` (`clear` + mở `/dang-nhap`).
  - `accountDeleted`: chỉ có nút chính `Đã hiểu` (`clear`).
  - Nút Back trên Android gọi `clear` qua `dismiss` của `UpdateDialog`.
- Thêm tiêu đề ngắn song ngữ vi/en trong cùng khối `defineMessages` (`accountDeletedTitle`, `signedOutTitle`, `mergedElsewhereTitle`).
- Ẩn hộp thoại khi đang ở màn đăng nhập (`path.split('?')[0] === '/dang-nhap'`) và không tự gọi `clear` để thông báo còn giữ khi rời màn.
- Bỏ `banner` khỏi giá trị trả về của `useAccountNotice`, bỏ prop `topInset` của `AccountNotice`, gỡ logic trừ `screenInsets.top` trong `apps/mobile/App.tsx`, và xóa component `NoticeButton`, import (`Pressable`, `View`) cùng các style banner không còn dùng.
- Thêm unit test Jest cho `AccountNotice` và `useAccountNotice`.
- Cập nhật `apps/mobile/src/chat/chatFailure.ts` (kèm `apps/mobile/__tests__/chatFailure.test.ts`) báo rõ vi/en cần đăng nhập lại (`retry: false`) khi lỗi `unauthorized` có mã `account_merged` hoặc `signed_out` từ `packages/api-client/src/session/core.ts`.

## Tệp đã sửa / thêm
- `apps/mobile/src/shell/AccountNotice.tsx`
- `apps/mobile/App.tsx`
- `apps/mobile/__tests__/AccountNotice.test.tsx` (mới)
- `docs/nhat-ky/viec/2027-01-02-popup-dang-nhap.md` (mới)

## Chưa kiểm chứng
- Chưa chạy được lệnh shell (`jest`, `tsc --noEmit`, `eslint`) do phiên hiện tại bị chặn quyền chạy `run_command` (yêu cầu chỉ sửa tệp).
- Chưa rà soát toàn bộ repo bằng `git grep` xem còn chỗ nào ngoài `apps/mobile/App.tsx` gọi `useAccountNotice().banner` hoặc truyền `topInset` vào `AccountNotice` hay không.
- Chưa kiểm thử hiển thị thực tế và nút Back trên máy thật / trình giả lập Android & iOS (đặc biệt độ dài tiêu đề/mô tả và chuyển ngôn ngữ vi/en).

## Đã kiểm thêm (cùng ngày)
- `tsc`, toàn bộ Jest (975 đạt, 5 bỏ qua), eslint không lỗi.
- Ảnh pop-up chụp trên điện thoại thật bằng bản thử debug ép trạng thái "đã gộp" (không phải trạng thái thật từ máy chủ). Câu báo lỗi chat mới mới chỉ kiểm bằng test.

## Máy chủ thử (phát hành RN 1.1.0)
- Chủ dự án cho phép chép `tools/van-hanh/dong-bo-phien-ban.mjs` từ `main` lên `/opt/becutit/van-hanh/`; bản cũ giữ là `.bak-20270102`. Sau đó `/v1/app/version` trả 1.1.0 cho `rn` và `apk`; nút Kiểm tra cập nhật trên 1.1.0 báo bản mới nhất.
- Hộp tài khoản chờ màn chào và hộp cập nhật đóng rồi mới hiện (ảnh chụp đầu cho thấy hai hộp chồng nhau).
