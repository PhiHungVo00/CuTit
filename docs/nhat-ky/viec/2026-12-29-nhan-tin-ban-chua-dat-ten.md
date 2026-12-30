# 29/12/2026 · Báo rõ khi chưa nhắn tin được cho bạn mới kết

- **Phiên:** Claude (kênh đồ-án-mobile, luồng Gợi ý kết bạn). Nhánh `claude/nhan-tin-ban-chua-dat-ten-20261229`, issue #532, PR #533.
- **Chủ dự án gặp:** kết bạn xong, bấm Nhắn tin thì báo "Hiện chưa thể nhắn tin cho bạn này". Cả hai đặt tên bạn bè (handle) thì gửi và nhận được.

## Nguyên nhân
Mã mời kết bạn được ngay cả khi chưa có tên bạn bè (cố ý, để khách và nhiệm vụ tuần dùng được). Nhắn tin thì `chatEligibility` đòi CẢ HAI có tên. Test `chat-ban-chua-dat-ten.test.mjs` tách từng điều kiện:

| Điều kiện | Gateway trả | Người bấm thấy |
|---|---|---|
| Chỉ người gửi thiếu tên | 409 `handle_required` | Màn chọn tên bạn bè (đúng) |
| Chỉ người nhận thiếu tên | 404 `peer_unavailable` | Câu cụt ở trên |
| Cả hai thiếu | 409, xong phần mình thì 404 | Chọn tên, rồi câu cụt |
| Người nhận là khách, bị khóa chat, chờ xóa, đã chặn mình | 404 thân y hệt | Câu cụt (cố ý không nói lý do) |
| Người nhận vừa đặt tên | 200 ngay | Không dính bộ nhớ đệm 60 giây |

Lỗi thứ hai tìm thấy: khách mở Tin nhắn rồi tạo tài khoản (hoặc liên kết Google) thì cổng chat còn nhớ là khách tới 60 giây, nên vẫn thấy "Tạo tài khoản để nhắn tin".

## Đã sửa
- Người gửi: câu mới có cách gỡ và nút Thử lại (`OpenDirectMessage.tsx`). Chỉ nói "có thể", vì Gateway không cho biết lý do ở phía người kia.
- Người nhận: màn Bạn bè nhắc "Còn một bước nữa để bạn học nhắn tin được cho bạn" khi chính mình chưa có tài khoản hoặc tên bạn bè (`ChatSetup.tsx`, chunk lười, gọi `GET /v1/chat/settings` có sẵn).
- Gateway: quên kết quả "là khách" ngay khi khách thành tài khoản (`authPassword.ts`, `identities.ts`). Cần cập nhật máy chủ mới có tác dụng; hai phần trên thì không cần.

Không đổi hợp đồng API, cơ sở dữ liệu hay điều kiện nhắn tin.

## Đã kiểm / chưa kiểm
- Xem CI của PR. Ảnh trước và sau lấy từ `e2e/ban-be-chua-dat-ten.spec.ts`.
- Chưa kiểm: trên becutit.me, trên APK, và app React Native (`apps/mobile`, PR #413) có cùng câu báo này.
- Lượt `Chuỗi cùng bạn ON` đỏ sẵn trên main từ 28/12: `288cbe47` cho Gateway thử tự phát hành nội dung nhưng chỉ khai báo ở `verified-xp-smoke.yml`, còn `diligence-smoke.yml` chỉ chạy khi có PR sửa `FriendsPanel.tsx` nên chưa ai thấy. Đã thêm đúng cờ đó.
