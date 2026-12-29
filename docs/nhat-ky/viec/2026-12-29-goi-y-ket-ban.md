# 29/12/2026 · Gợi ý kết bạn và thêm bạn nhanh

- **Phiên:** Claude (kênh đồ-án-mobile, luồng Gợi ý kết bạn). Nhánh `claude/goi-y-ket-ban-20261229`, issue #534, PR #535, chồng lên #533.
- **Chủ dự án muốn:** kết bạn dễ hơn, có đề xuất như Facebook; làm cả web, app React Native và trang quản trị.

## Đã làm
- **Gợi ý cho bạn** ở màn Thêm bạn và tab Bạn bè (sau danh sách bạn, theo luật 3 của QUY-TAC-MOBILE): bạn của bạn, người cùng nhóm học. Mỗi người có lý do ("2 bạn chung · Cùng nhóm …"), một nút Mời, một nút bỏ qua. Hiện 3 người, bấm Xem thêm ra tối đa 20.
- **Lời mời đến** hiện ngay ở hai màn đó, chấp nhận tại chỗ (trước đây nằm sau hai lần bấm).
- **Link mời**: tạo mã xong bấm Gửi link mời là mở bảng chia sẻ của máy, không có thì chép link `/moi/<mã>`. Người nhận chưa có tên hiển thị thì đặt ngay tại màn nhập mã.
- Màn Thêm bạn hiện tên bạn bè của mình; hai người mời nhau thì báo đã là bạn.
- **Quyền riêng tư**: công tắc "Gợi ý mình cho người khác" cuối màn Thêm bạn (`social_profiles.suggestible`, mặc định bật).
- **Quản trị**: công tắc "Gợi ý kết bạn" trong Bật/tắt và giới hạn, có hiệu lực cho web và app vì chặn ở Gateway.

## Luật ở Gateway (`services/social/suggestions.ts`)
- Không gợi ý: người lạ, đã là bạn, chặn nhau (hai phía, kể cả sau khi bỏ chặn), đã có lời mời giữa hai người (trừ lời mời đã hủy), một trong hai đã bỏ qua hay hủy kết bạn người kia, tắt "tìm thấy" hoặc tắt gợi ý, không qua `chatEligibility`.
- Cầu nối cũng phải qua cổng chat và bật gợi ý, nên khách không vô tình lộ ai là bạn của mình. Không trả tên người bạn chung, id người dùng hay tên bạn bè; `id` là mã mờ gắn với người xem.
- Kết bạn bằng mã thì đóng luôn lời mời bằng tên còn chờ giữa hai người (lỗi cũ, nay lộ rõ vì lời mời hiện ở tab Bạn bè).
- Mời qua gợi ý dùng chung hạn mức 20 lời mời/ngày và chung đường tạo lời mời với nhập tên.
- API mới: `GET /v1/friends/suggestions`, `POST …/:id/invite`, `DELETE …/:id`.

## Lưu ý
- **Phải cập nhật máy chủ** (migration `0034_friend_suggestions`: một bảng, một cột; đứng sau `0033_session_app_version` của #537, nên #537 phải vào main trước) thì gợi ý mới hiện. Web gặp Gateway cũ thì ẩn mục gợi ý và công tắc, phần còn lại vẫn chạy.
- Snapshot `0034` viết tay vì máy làm việc không cài được gói, và CI không kiểm lệch schema. Ai có máy đủ gói nên chạy `pnpm --filter gateway db:generate` một lần, phải ra "No schema changes".
- Chưa có bạn và chưa vào nhóm nào thì không có gợi ý (cố ý, spec 25/11 cấm liệt kê người dùng). Người mới dùng link mời.
- Mặc định bật nên tên hiển thị của người học sẽ hiện với bạn của bạn bè và người cùng nhóm. Đã sửa `DATA-SAFETY.md`, `DANH-GIA-TAC-DONG.md`; chủ dự án quyết có giữ mặc định này không.
- Chưa có thông báo đẩy khi có lời mời kết bạn.

## Đã kiểm / chưa kiểm
- Xem CI của PR. Ảnh lấy từ `e2e/ban-be-goi-y.spec.ts` và `apps/admin/e2e/admin.spec.ts`.
- Chưa kiểm: trên becutit.me, trên APK.
