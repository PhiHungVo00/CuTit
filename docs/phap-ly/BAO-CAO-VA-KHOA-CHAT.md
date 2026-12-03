# Báo cáo tin nhắn, khóa chat và quyền của chủ app (Dự án 4, Task 17)

> Tài liệu vận hành + pháp lý cho phần "báo cáo / khóa chat". Chưa có luật sư rà; đồ án môn học (SE405.R11), không phát hành Google Play.

## 1. Chủ app thấy gì và không thấy gì

| Chủ app **thấy** | Chủ app **không** thấy |
|---|---|
| Báo cáo do người dùng gửi: lý do, ghi chú của người báo (≤ 500 ký tự), mã người dùng rút gọn 8 ký tự | Email, tên đăng nhập, handle của hai bên |
| **Snapshot** ≤ 30 tin chụp lúc báo cáo: CHỈ tin của người bị báo cáo và của chính người báo cáo (không bao giờ tin người thứ ba trong nhóm), chỉ phần người báo cáo có quyền xem | Phần còn lại của cuộc trò chuyện (không có route duyệt hội thoại nào) |
| Ảnh/giọng nói nằm trong snapshot, bằng URL ký sống 5 phút | Tệp ngoài snapshot |
| Nhật ký `admin_audit_log` mọi lần xem/xử lý (giữ 2 năm) | — |

Mỗi lần mở chi tiết, xin URL tệp, xử lý, khóa, gỡ khóa đều ghi `admin_audit_log` **trong cùng transaction** (thao tác lỗi thì không có dòng).

## 2. Ai được báo cáo
- Người báo cáo phải **đủ điều kiện chat** (không khách, đủ 18, có handle, không bị khóa, không chờ xóa) và **đang là thành viên** cuộc trò chuyện. Người dưới 18 hoặc người ngoài cuộc → bị từ chối, không ghi gì.
- Người bị báo cáo phải từng ở trong cuộc trò chuyện đó; không tự báo cáo mình.
- Snapshot chỉ gồm tin sau mốc "xóa cho riêng mình"/ngày vào nhóm của người báo cáo; chỉ tin của người bị báo cáo và của người báo cáo; nếu người báo cáo đã chặn người bị báo cáo thì chỉ lấy tin họ gửi **trước lúc chặn** (chặn trước, báo cáo sau vẫn có bằng chứng); **không** chụp nội dung tin đã thu hồi trước đó.
- Tối đa 10 báo cáo/người/24 giờ (`report_limit`).

## 3. Bằng chứng và thời hạn giữ
- Snapshot giữ chữ nên **người gửi thu hồi tin sau khi bị báo cáo không xóa được bằng chứng**; tệp trong snapshot được ghim (`pinned_by_report`) nên job dọn không xóa.
- Ghim bằng chứng **khóa hàng `conversations`** (FOR UPDATE) để không đua với giải tán nhóm.
- Đóng báo cáo **chưa** xóa gì: toàn bộ bằng chứng (đoạn chụp, ghi chú của người báo, tệp ghim) được giữ thêm **30 ngày sau khi đóng**; báo cáo còn mở/đang xem thì giữ đến khi đóng.
- Quá 30 ngày, job dọn hằng ngày xóa đoạn chụp và ghi chú, **bỏ ghim** các tệp không còn báo cáo nào khác giữ (tệp thành tệp chat thường; không còn tin nào gắn thì bị xóa khỏi kho) và dọn **nhóm đã giải tán** (tin/thành viên/tệp). Dòng báo cáo, lý do và kết quả xử lý vẫn còn. Bảng hạn lưu: `docs/van-hanh/DON-DEP-CHAT.md`.

## 4. Hậu quả của từng cách xử lý
| Cách xử lý | Tác động |
|---|---|
| Bỏ qua (`dismiss`) | Đóng báo cáo, không thông báo ai |
| Cảnh báo (`warn`) | Người bị báo thấy cảnh báo của chính mình qua `GET /v1/chat/warnings` (lý do + thời điểm, 30 ngày; **không** có người báo, cuộc trò chuyện hay nội dung). Chưa có chuông/đẩy: giao diện app hiển thị là việc sau |
| Khóa chat (`restrict`, có hạn hoặc vĩnh viễn) | Ghi `chat_restrictions`; mọi kết nối WS của người đó đóng `4403` **ngay**, cổng điều kiện bỏ cache nên gửi tin/gọi/nhóm/lời mời trả `chat_restricted` ngay. **Học tập không bị ảnh hưởng.** Người bị khóa tự rời mọi cuộc gọi còn mở ngay. Hết hạn thì tự hết hiệu lực; chủ app gỡ ngay bằng `POST /admin/v1/chat/users/:id/lift` |

Không có khung kháng nghị trong app (đồ án). Người bị khóa liên hệ chủ app ngoài ứng dụng.

## 5. Giới hạn đã biết (ghi thẳng, không tô vẽ)
- **Chưa có step-up (xác thực lại) cho hành động nhạy cảm** — chờ Dự án 5b; hiện chỉ cần phiên TOTP đang hiệu lực.
- CLI `admin:chat-restrict` chạy ngoài Gateway nên không đóng được WS đang mở; khóa có hiệu lực sau ≤ 60 giây (cache cổng điều kiện). Khóa qua trang quản trị có hiệu lực ngay (một tiến trình Gateway — bản đầu một instance).
- Hàng chờ chưa thông báo email cho chủ app khi có báo cáo mới.
- Báo cáo không có "ghi chú của quản trị" riêng (cột `note` là của người báo); ghi chú khi khóa lưu ở `chat_restrictions.reason`.
- Chưa đánh giá pháp lý về lưu nội dung tin trong snapshot (không E2EE, nội dung là dữ liệu cá nhân): cần nêu ở chính sách riêng tư (Task 19).

## 6. Lệnh vận hành
```
pnpm --filter @vietlearning/gateway admin:chat-restrict restrict --user-id <uuid> --reason "<lý do>" [--days N]
pnpm --filter @vietlearning/gateway admin:chat-restrict lift --user-id <uuid>
```
Ghi `admin_audit_log` với tác nhân `cli`. PGlite (dev): dừng Gateway trước khi chạy.
