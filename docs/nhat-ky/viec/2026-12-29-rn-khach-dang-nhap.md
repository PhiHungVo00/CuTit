# 2026-12-29 · App RN: học thử rồi đăng nhập không còn kẹt tiến độ (#510)

**Lỗi:** học thử (khách) có tiến độ, rồi đăng nhập bằng mật khẩu vào tài khoản có sẵn. Web hỏi "gộp hay chỉ dùng tiến độ của tài khoản"; app RN đăng nhập thẳng, sau đó thấy dữ liệu trên máy là của khách cũ nên báo `sync-owner` và dừng đồng bộ hẳn. Khách chưa học gì cũng kẹt. Google không kẹt ở đường có hộp gộp, nhưng kẹt nếu máy chủ cho vào thẳng.

**Lỗi thứ hai, cùng gốc:** app RN không tự tạo phiên khách khi học, nên người học từ lúc cài rồi **đăng ký** cũng kẹt `sync-owner`, và bấm Đăng xuất không có tác dụng (đợi đồng bộ mãi). Bài iOS ở `1502a210` dừng đúng chỗ này: đăng ký, mở lại app, kiểm phiên đều đạt, rồi đăng xuất không về màn đăng nhập. Đồng hồ học cộng giây sau 15 giây chạm màn, nên chỉ cần gõ form đăng ký chậm hơn 15 giây là dính; Android gõ nhanh nên không gặp. Suy từ mã, chờ lượt iOS sau xác nhận.

**Đã làm** (`syncEngine.ts`, `LoginScreen.tsx`):
- Hỏi trước khi đăng nhập, cùng chữ và cùng luật "có tiến độ" với web. Không tính giây học.
- `signInKeepingLocal` bọc mọi đường đăng nhập và đăng ký. Lựa chọn được **lưu trước khi gọi máy chủ** (`handover`), nên tắt app hay mất mạng giữa chừng thì lần sau làm nốt.
- Gộp: tải dữ liệu máy lên tài khoản với mã sự kiện mới, bỏ hàng đợi cũ (dữ liệu trong hàng đợi đã nằm trong kho học, gửi cả hai sẽ cộng XP hai lần).
- Bỏ: chỉ có hiệu lực với đúng tài khoản vừa đăng nhập. Phiên khác thì luôn giữ tiến độ.
- Học khi chưa từng có phiên: máy được đánh dấu trắng lúc cài, nên dữ liệu sau đó là của người đang dùng máy và đi theo khách hoặc tài khoản đầu tiên.
- Tài khoản đang chờ xóa: chưa trả lời "Khôi phục?" thì chưa gửi, chưa kéo gì. Không khôi phục thì tiến độ còn nguyên cho phiên sau.
- Khách đã bị gộp ở máy khác: chỉ gửi nốt hàng đợi với mã cũ. Dấu này được lưu, mở lại app vẫn nhớ.
- Dữ liệu của một **tài khoản** giữ lại trên máy (tài khoản bị khóa) vẫn không bao giờ sang tài khoản khác.

**Khác web, có chủ ý:** khi gộp, số bài đã học và số băng lấy số lớn hơn, giống `merge.ts` của Gateway. Web gửi thẳng số của máy nên máy 2 bài gộp vào tài khoản 30 bài làm tài khoản tụt còn 2. Web được sửa ở PR #541.

**Kiểm:** `guestHandover.test.ts` (máy chủ giả nhớ XP và mã theo từng người) và hai bài màn hình ở `loginMerge.test.tsx`. Chưa thử trên máy thật với máy chủ thật.

### Đối chiếu với #547 (issue #546), chưa đưa vào

#547 cất dữ liệu khách vào một vùng riêng thay vì gộp, khi hàng đợi còn mục chưa gửi được hoặc máy chưa từng có
phiên (`rec.owner === null`). Đọc mã: người học thử lúc chưa có mạng rồi đăng nhập và chọn "gộp" sẽ thấy tiến độ
trống, vì phần học bị cất đi và chưa có màn nào lấy lại. Web thì gộp phần đó vào tài khoản, nên bản ở đây giữ như web.
Phần cất riêng để không gán nhầm chủ vẫn đáng xem; cần chủ dự án chọn hướng trước khi gộp hai bản.
