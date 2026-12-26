# Rớt mạng lúc gia hạn đăng nhập làm app bị đăng xuất

Phiên Claude trên máy (luồng thông báo Android), ngày 26/12/2026. Mã do OpenCode (DeepSeek) viết, Claude rà và chạy test. Issue 410.

- **Thấy ở đâu:** thử thông báo trên máy ảo 25/12. Gateway đã xoay refresh token lúc 15:03:22 nhưng phản hồi bị mất; app gửi lại token cũ lúc 15:08:56, bị trả 401, tự đăng xuất và ngừng nhận thông báo.
- **Nguyên nhân:** Gateway chỉ cho gửi lại token vừa xoay trong 60 giây. Mạng rớt lâu hơn thì bị coi là token bị dùng lại, cả họ token bị thu hồi.
- **Sửa:** `apps/gateway/src/services/auth/tokens.ts`, `REFRESH_RETRY_MS` từ 60 giây lên 24 giờ. Các điều kiện khác giữ nguyên: token kế tiếp đã được dùng, đã đăng xuất hay tài khoản chờ xóa thì vẫn từ chối.
- **Đánh đổi:** ai lấy được token cũ đã xoay có thể đổi nó trong tối đa 24 giờ thay vì 60 giây, miễn là máy thật chưa dùng token mới. Khi máy thật làm mới lần kế tiếp thì cả họ token bị thu hồi như trước.
- **Chưa cứu được:** mất phản hồi rồi mất mạng quá 24 giờ thì vẫn phải đăng nhập lại.
- **Đã kiểm:** `test/auth-refresh-retry.test.mjs` với hằng số cũ: 6 đạt, 1 hỏng (ca 5 phút 34 giây). Với bản sửa: 7 đạt. 12 tệp test đăng nhập, phiên, xóa, gộp tài khoản và tách dữ liệu đạt; riêng `data-isolation` ca 122 cần chạy với `BECUTIT_ENV_FILE` trống vì máy này có sẵn `GOOGLE_WEB_CLIENT_ID` (bản cũ cũng hỏng như vậy).
- **Chưa kiểm:** trên điện thoại thật. Có tác dụng với người dùng sau khi cập nhật Gateway.
- **Chưa làm:** dòng "Phiên đăng nhập đã hết hạn" còn lại sau khi đăng nhập lại; tệp `apps/host-shell/src/account/bootstrap.ts` đang có phiên khác sửa.
