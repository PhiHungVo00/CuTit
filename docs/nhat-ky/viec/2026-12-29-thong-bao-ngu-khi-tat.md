# 29/12/2026 · Job thông báo hàng loạt để cơ sở dữ liệu ngủ khi công tắc tắt

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/thong-bao-ngu-khi-tat-20261229`.
- **Lỗi cũ** (đã ghi ở `2026-12-26-thong-bao-hang-loat.md`): có chiến dịch đến hạn mà công tắc thông báo tắt thì job hỏi cơ sở dữ liệu mỗi 30 giây, Neon không ngủ được và tốn giờ máy miễn phí.
- **Sửa:** lúc tắt chỉ thử lại mỗi 30 phút. Chủ app đổi công tắc `push` hoặc `broadcastPush` ở Cài đặt thì job được đánh thức ngay, nên bật lại là gửi liền. Lỗi cơ sở dữ liệu vẫn thử lại sau 30 giây như cũ.
- **Tệp:** `apps/gateway/src/jobs/broadcastDispatch.ts`, `routes/admin/{index,settings}.ts`, test `broadcast-dispatch-idle.test.mjs`. Không đổi giao diện, API hay dữ liệu.
- **Đã kiểm:** xem CI của PR. **Chưa kiểm:** đo thật trên Neon, gửi FCM thật.
