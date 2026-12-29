# 29/12/2026 · Phần còn lại của #218: thử thách 1–1 và màn soạn sự kiện nhóm

- **Phiên:** Claude (kênh đồ-án-mobile). Issue #516, nhánh `claude/su-kien-ro-lich-20261229`, gộp nhánh `dot/private-game-visuals` (#218) lên `main` `71f08a29`.
- **Giữ bản main:** `PrivateEventsPanel.tsx` (thẻ sổ tay làm lại sau #218). Bỏ biểu tượng lịch nhóm không còn dùng.
- **Lấy từ #218:** quản trị tách quy tắc, lịch, trạng thái và 4 lựa chọn khi duyệt đề; thử thách 1–1 có biểu tượng, thanh tiến độ câu và thẻ kết quả với Cu Tít.
- **Không đổi:** cờ, API, quyền, cách tính điểm, ngân sách gói.
- **Đính chính:** hai tính năng **đang bật ở bản phát hành** (`phat-hanh.yml` đặt `VITE_FRIEND_CHALLENGES_ENABLED`, `VITE_PRIVATE_EVENTS_ENABLED` là `true`), chỉ tắt ở bản dựng CI thường. Vì vậy trước nay không ca trình duyệt nào chạy tới chúng.
- **Thêm kiểm thử:** workflow `su-kien-thach-dau-smoke.yml` dựng bản bật cờ rồi chạy `friend-challenges.spec.ts` (hai tài khoản thử, Gateway thật PGlite), `su-kien-nhom.spec.ts` (mới, Gateway giả lập), ca hướng dẫn và menu quản trị khi có mục Sự kiện. `start-e2e-gateway.mjs` nay cho qua cờ `FRIEND_CHALLENGES_ENABLED`; trước đó cờ bị lọc mất nên ca thách đấu không thể chạy.
- **Ảnh trước/sau:** cùng workflow, nhánh nháp `claude/anh-truoc-su-kien-20261229` (main cộng phần kiểm thử) cho ảnh trước. Không gộp nhánh nháp đó.
- **#227** (ảnh đại diện Bạn bè) không cần nữa: `main` đã có `FriendAvatar.tsx` làm sau đó.
- **Chưa kiểm:** điện thoại thật; máy chủ thử có bật hai cờ này ở Gateway hay không.
