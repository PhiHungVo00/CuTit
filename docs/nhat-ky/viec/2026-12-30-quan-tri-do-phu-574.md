# Hoàn thiện độ phủ quản trị theo issue #574

- **Phiên** Codex, worktree `wt-y2/admin`, ngày 30/12/2026.
- **Trạng thái** Đã hoàn thành phần vá và kiểm thử cục bộ trong phạm vi.

## Thay đổi

- `chatAttachments.ts` đọc hạn mức chat hiệu lực lúc nhận yêu cầu. `diligence.ts` và `verifiedXp.ts` đọc hạn mức lời mời bạn bè hiệu lực theo cùng cơ chế.
- Contract, API client, route và trang Người dùng bổ sung đặt lại tên bạn bè. Chỉ chủ app có quyền thao tác. Route ghi `user.handle_reset` cùng giao dịch với lần thay đổi, xóa bộ nhớ đệm điều kiện chat sau khi thành công và cho người học đặt tên mới ngay. Nhật ký chỉ ghi tài khoản đích và thông tin thao tác theo mẫu hiện có.
- Trang Số liệu hiển thị số nhóm còn thành viên, số lượt chặn còn hiệu lực và số sự kiện còn lưu theo 7 trạng thái. Mốc bắt đầu tính vào đang diễn ra, mốc kết thúc tính vào đã kết thúc đối với sự kiện đã phát hành. Gateway cũ có thể thiếu các trường mới, khi đó giao diện bỏ qua các hàng tương ứng. Nhãn Việt/Anh đi qua từ điển riêng của quản trị.
- Cập nhật [bảng đối chiếu](../../qa/quan-tri-phu-tinh-nang.md). Công cụ dò trùng tệp báo một số PR có giao nhau, gồm #575 và #551 ở trang Người dùng. Phần vá thực hiện trong worktree đã giao cho #574.

## Kiểm tra

- Trước khi sửa, 4 ca Gateway và 3 ca giao diện mới báo đỏ theo các thiếu sót đã xác nhận.
- Gateway dùng PGlite trong bộ kiểm thử. Sáu tệp `admin-settings`, `admin-runtime-settings`, `admin-users`, `admin-metrics`, `admin-metrics-periods`, `admin-stats` đạt 29/29. Chạy lại riêng ca đặt lại tên bạn bè sau khi bổ sung xác minh xóa bộ nhớ đệm, đạt 1/1.
- Admin chạy Vitest cho `UsersPage`, `MetricsPage`, `StatsSection`, `friendly` và `App`, đạt 59/59. Biên dịch TypeScript cho contracts, Gateway và API client, kiểm kiểu admin với `tsc --noEmit`, và `git diff --check` đều đạt.
- CI toàn repo, E2E trên trình duyệt, kiểm tra giao diện trực quan và truy vấn trên PostgreSQL thật chưa chạy.
