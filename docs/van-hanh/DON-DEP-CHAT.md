# Xóa tài khoản và dọn dữ liệu chat (dự án 4)

## Khi xóa tài khoản
- **Chờ xóa 30 ngày:** rời cuộc gọi, đóng kết nối WebSocket; dữ liệu giữ nguyên, người khác thấy "không khả dụng". Khôi phục thì trở lại.
- **Xóa cứng** ("Xóa ngay" hoặc hết 30 ngày), một giao dịch (`eraseAccount`, `services/auth/lifecycle.ts`):
  - mọi tin họ gửi mất chữ và tệp (kể cả tin đã thu hồi), giữ dòng để thứ tự tin không đứt;
  - tệp họ tải lên bị xóa khỏi kho (lỗi thì nằm ở `blob_deletions`, job thử lại), trừ tệp đang là bằng chứng báo cáo;
  - nhóm họ làm chủ chuyển cho thành viên vào sớm nhất; không còn ai thì xóa nhóm;
  - tên bạn bè, chặn, lời mời, token đẩy bị xóa theo.
- **Gộp khách vào tài khoản:** khách không có dữ liệu chat nên không chuyển gì. Cột `is_adult` và `age_declared_at` còn trong DB nhưng không còn được dùng (bỏ giới hạn tuổi ngày 18/12/2026).

## Dọn định kỳ (`jobs/chatCleanup.ts`: sau khởi động 2 phút, rồi 24 giờ một lần)
| Dữ liệu | Hạn | Việc làm |
|---|---|---|
| Bằng chứng báo cáo (đoạn chụp, ghi chú, tệp ghim) | 30 ngày sau khi đóng; báo cáo mở giữ mãi | xóa nội dung, bỏ ghim; dòng báo cáo + kết quả xử lý còn lại |
| Tệp tải lên chưa gắn tin | 1 giờ | xóa |
| Lời mời kết bạn còn chờ | 30 ngày | chuyển `canceled` |
| Token thông báo đẩy | không dùng 60 ngày, hoặc bị FCM loại 7 ngày | xóa |
| Cuộc gọi còn mở | 6 giờ | đóng `timeout` |

**Không tự xóa:** tin nhắn và lịch sử cuộc gọi (đặc tả: lưu vĩnh viễn, chỉ mất khi người đó xóa tài khoản).

Gateway ngủ (Render free) thì job chạy lại 2 phút sau khi thức. Bản sao lưu DB theo hạn riêng của sao lưu.
