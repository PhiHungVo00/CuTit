# 2026-12-29 · Web: gộp tiến độ khi đăng nhập bằng mật khẩu (#540)

**Lỗi (tái hiện được bằng test trên main):** đang học thử rồi đăng nhập bằng mật khẩu vào tài khoản có sẵn và chọn gộp.
- `progress.set` ghi đè ở Gateway (lần ghi mới thắng), nên máy 2 bài gộp vào tài khoản 30 bài làm tài khoản tụt còn 2 bài. Số băng và mục tiêu ngày cũng bị thay.
- Hàng đợi chưa gửi của khách được đẩy lên tài khoản **trước** khi engine biết phiên đã đổi chủ, sau đó engine tải lại toàn bộ dữ liệu máy với mã mới. Phần chưa gửi bị cộng XP hai lần (50 thành 70 trong test).

**Đã sửa:** sau khi đăng nhập, `flush({ newOwner: true })` hỏi máy chủ phiên này của ai trước khi gửi. Đúng là chủ mới thì bỏ hàng đợi của khách (dữ liệu đó đã nằm trong kho học), giữ số bài và số băng lớn hơn như `merge.ts` của Gateway, giữ mục tiêu ngày của tài khoản, rồi tải lên một lần. Cờ được lưu, mất mạng hay mở lại app vẫn đúng. Không đổi giao diện, không đổi máy chủ.

**Kiểm:** 5 test mới trong `packages/state/test/sync-merge.test.mjs`; 3 trong số đó đỏ trên main.

**Chưa làm:** tài khoản đã lỡ bị tụt số bài trước đây không tự khôi phục được (Gateway không giữ số cũ). XP, bài đã xong và huy hiệu của các tài khoản đó không mất.

**App React Native:** cùng lỗi gốc nhưng nặng hơn (kẹt đồng bộ), sửa ở nhánh `claude/rn-hoan-thien-20261229` (#510).
