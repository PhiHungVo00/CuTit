# Một ô tìm bạn (30/12/2026, issue #610)

Phiên Claude "Đi thử app như người mới". Chủ dự án muốn một ô gõ gì cũng ra, giống Facebook/TikTok.

- Màn Thêm bạn: một ô nhận tên (không dấu), @tên, mã mời, link; hiện kết quả khi gõ.
- Gateway: `services/social/search.ts`, `routes/friendSearch.ts`, migration 0037 (`findable_by_name`), công tắc quản trị `friendSearch`. Giao diện do agy (Gemini Helium) làm, Claude rà và sửa logic.
- Riêng tư: người lạ chỉ ra theo tên khi tự bật (mặc định tắt). Đã cập nhật spec 5.2.
- Rà `kien-truc`: 4 lỗi chặn (người bị khóa vẫn mời được, dò @tên không giới hạn, tên dạng 4+4 chữ và mã gõ liền bị hỏng) và 4 lỗi nhỏ, đã sửa hết.

Đã kiểm: gateway friend-search 7/7, mfe-social 286/286, e2e bạn bè trên Pixel 7. Chưa kiểm: điện thoại thật; bản React Native chưa làm (PR #557 đang giữ).
