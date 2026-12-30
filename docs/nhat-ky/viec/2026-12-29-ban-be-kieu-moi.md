# Làm lại màn Bạn bè cho thân thiện như Facebook

> Chủ dự án, 29/12/2026: "tôi kêu bạn nghiên cứu cái kiểu kết bạn làm giống face cho thân thiện". Nhánh `claude/ban-be-kieu-moi-20261229`, đặt trên `claude/goi-y-ket-ban-20261229` (#535).
> Học cách vận hành, không chép logo, biểu tượng hay màu của Facebook. Giao diện vẫn theo `QUY-TAC-MOBILE.md`.

## Facebook làm thế nào (đã đọc)

| Điều học được | Nguồn |
|---|---|
| Gợi ý lấy từ bạn của bạn và người cùng nhóm, xếp theo bạn chung; mỗi người có nút bỏ (X hoặc "Remove"); chủ tài khoản giới hạn được ai thấy mình | [Meta, People You May Know](https://transparency.meta.com/features/explaining-ranking/fb-people-you-may-know/) |
| Lời mời hiện ảnh, tên, số bạn chung và bấm xem được bạn chung là ai; hai nút Xác nhận và Xóa; bấm Thêm bạn thì nút đổi ngay thành "đã gửi", rồi gợi ý thêm người quen | [Dummies](https://www.dummies.com/article/technology/social-media/facebook/how-to-send-and-respond-to-facebook-friend-requests-148870/) |
| Có chỗ xem lời mời đã gửi và hủy | [Android Authority](https://androidauthority.com/cancel-friend-request-facebook-3236062) |
| Tab Bạn bè gom lời mời và gợi ý một chỗ | [TechCrunch 27/3/2025](https://techcrunch.com/2025/03/27/facebook-debuts-a-revamped-friends-tab-as-part-of-its-return-to-og-facebook), [Meta](https://about.fb.com/news/2025/03/bringing-magic-of-friends-back-to-facebook/) |
| Hủy kết bạn nằm trong menu của từng người, không phải nút to | [Trợ giúp Facebook](https://www.facebook.com/help/172936839431357) |
| **Đừng chép:** danh sách lời mời trôi sang danh sách gợi ý với nút y hệt, người dùng bấm nhầm mời cả loạt. Ta tách khối, tiêu đề và chữ trên nút khác nhau | [Deceptive Patterns](https://deceptive.design/articles/facebooks-friend-request-list-becomes-an-invite-friends-list-as-you-scroll-down-making-it-easy-to-mistakenly-invite-friends) |

Vài trang trợ giúp của Facebook chặn đọc tự động nên không dùng.

## Màn mới

**Tab Bạn bè**, từ trên xuống:
1. Hai nút: Thêm bạn (đậm), Tin nhắn.
2. Lời mời kết bạn (n): ảnh to, tên, "Mai và 1 bạn chung khác", Chấp nhận / Xóa. Chấp nhận xong hiện nút Nhắn tin ngay tại chỗ.
3. Bạn bè (n): mỗi người một hàng gọn (ảnh, tên, phút học chung tuần này, nút nhắn tin, nút ⋯). Mục tiêu tuần và Hủy kết bạn nằm trong ⋯. Quá 5 người thì "Xem tất cả", có ô lọc tên.
4. Những người bạn có thể biết: thẻ ảnh to lướt ngang, Thêm bạn / ✕. Bấm Thêm bạn thì đổi thành "Đã gửi lời mời" và có Hủy.
5. Hoạt động chung (thử thách, sự kiện, chuỗi) như cũ, rồi Mời bằng link và Nhập mã mời.

Bỏ thẻ "Bạn là: …" (đã có ở Hồ sơ). Bỏ chặn mời khi đủ 5 bạn: máy chủ chỉ giới hạn 5 *nhiệm vụ tuần*, không giới hạn số bạn.

**Thêm bạn**: người trước, ô nhập sau. Lời mời, gợi ý dạng hàng, rồi "Không thấy bạn mình?" với một ô nhận cả tên bạn bè lẫn mã mời; công tắc riêng tư.

**Chưa có bạn**: Cu Tít chào, gửi link mời bằng một lần bấm.

## Máy chủ
- Gợi ý và lời mời thêm `mutualNames` (tối đa 2 tên); chỉ nêu bạn của chính người xem đang bật gợi ý.
- Ảnh của người gợi ý và người mời: `GET /v1/friends/suggestions/:id/avatar`, `GET /v1/friends/requests/:id/avatar`, hết hiện trong danh sách thì hết xem.
- Hủy lời mời vừa gửi: `DELETE /v1/friends/requests/:id`; lời gửi trả `requestId`. Lượt mời trong ngày không hoàn.
- **Không** làm danh sách "lời mời đã gửi": một dòng biến mất sẽ cho người gửi biết mình bị từ chối.
- Không có migration mới. Mọi trường mới đều tùy chọn, web chạy được với máy chủ cũ (không ảnh, không tên bạn chung, không nút Hủy).

## Riêng tư
Giữ nguyên ai được tìm thấy. Người được gợi ý nay hiện thêm ảnh và tên bạn chung, câu ở công tắc riêng tư nói rõ điều này. **Không** mở tìm theo tên hiển thị: cần chủ dự án quyết vì ai cũng tìm ra ai.

## Tiến độ
- [x] Nghiên cứu, chốt bố cục
- [x] Hợp đồng dữ liệu, máy chủ, api-client, test (chờ CI)
- [x] Web và test đã viết (chờ CI)
- [ ] Ảnh trước và sau, sửa theo ảnh
- [ ] App React Native
- 15:20 E2E pixel-7 của `b45f5d45` đạt, đã xem 11 ảnh. Sửa ba chỗ: nút trong thẻ gợi ý bị kéo cao gấp đôi, "Thêm bạn" xuống dòng ở 320 px (bỏ biểu tượng), biểu tượng dính chữ ở nút Thêm bạn khi chưa có bạn. Test ảnh iOS tìm chữ "Tìm bạn và lời mời" cũ, đổi sang "Thêm bạn".
