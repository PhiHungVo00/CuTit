# Quy tắc bố cục full màn (rút từ prototype CuTit-Sang-Toi-Dong-Bo.html)

Đo bằng Playwright trên mẫu ở 390 và 1440 (bước đo: render(tab), đo `.stage`, `.workspace`, `.panel`).

1. **Khung**: `.stage` rộng tối đa 1440, nền `--paper`, cao đúng `100dvh` (trừ thanh công cụ của mẫu). Lưới 3 cột: thanh tab | nội dung | cột phải.
   - >1040px: 194 | nội dung | 225 · 811–1040: 164 | nội dung | 178 · 591–810: 142 | nội dung (ẩn cột phải) · ≤590: một cột, thanh tab dưới đáy.
> Cập nhật 25/12/2026: phần bề ngang theo quy tắc 4 của `QUY-TAC-CHU-DU-AN.md` (nội dung **giãn hết khung**); giới hạn 870/690 của mẫu không còn áp dụng.

2. **Nội dung KHÔNG căn giữa dọc**: mọi thứ neo ĐẦU: đầu trang màu theo vùng, rồi thẻ. Đệm ngang 43 / 22 / 16 / 13 theo cỡ. Chỗ trống còn lại ở đáy là nền giấy trơn.
3. **Phần còn lại của chiều ngang** được dùng bằng cột phải "Nhịp học hôm nay" (số phút / mục tiêu, thanh tiến độ, link Xem nhiệm vụ) và thẻ "Một chút tiếng Việt". Cột phải có ở mọi tab chính và cả bài học (bài học vẫn giữ thanh tab và cột phải trên desktop).
4. **Mobile (≤590)**: lề 13px, thẻ rộng hết bề ngang, thanh tab dưới đáy; riêng chế độ tập trung (bài học `immersive`) ẩn thanh tab và nút hành động dính đáy (`.thumb-bar`, dính ở đáy khung nhìn khi nội dung dài).
5. **Nút hành động** (Kiểm tra, Tiếp tục) nằm TRONG thẻ, ngay dưới đáp án; chỉ dính đáy ở mobile.
6. **Nhân vật** nằm trong thẻ gặp gỡ (Bà Năm/Mai ở khung "Gặp...") hoặc trên bản đồ/đầu trang; không có nhân vật cỡ lớn trôi giữa khoảng trống.
7. Camera và Gọi thoại KHÔNG có màn full trong mẫu (Camera nằm trong Tra cứu, Gọi là màn riêng chưa có mẫu): áp quy tắc 1-2 (nội dung giãn hết khung, neo đầu).

Hệ quả cho app: không dùng `align-content:center`.
