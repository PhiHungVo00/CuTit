# Đối chiếu 9 chỗ giao diện · 18/12/2026

Ảnh bên trái là `main` tại `8ebfa9fe`; bên phải là bản sửa. Cùng trình duyệt Chromium, thiết bị giả lập cùng kích thước, cùng ngôn ngữ tiếng Việt và cùng dữ liệu thử trên Gateway PGlite cô lập. Ảnh 1.280 px cắt bớt hai lề desktop để dễ đọc. Không dùng tài khoản, bản ghi hay dữ liệu người học thật.

| Mục | 390 × 844 px | 1.280 × 850 px |
|---|---|---|
| 1–2. Ô Tên hiển thị, Quay lại và căn giữa nút ở Tiến độ/Ghép câu | [Mở ảnh](390-1.webp) | [Mở ảnh](1280-1.webp) |
| 3. Khoảng cách nút quay lại trên cả bốn màn | [Mở ảnh](390-2.webp) | [Mở ảnh](1280-2.webp) |
| 4–6. Tiêu đề Thêm bạn, biểu tượng Quyền riêng tư, nhãn và khoảng trống Luyện tập | [Mở ảnh](390-3.webp) | [Mở ảnh](1280-3.webp) |
| 7–9. CTA Ghép câu khi mở, dấu Phát âm và gợi ý ô nhắn | [Mở ảnh](390-4.webp) | [Mở ảnh](1280-4.webp) |

Đã đo 78/78 điểm trên 13 màn/trạng thái × ba kích thước × hai ngôn ngữ. Nút **Kiểm tra câu** cao 48 px, nằm trọn trên thanh tab ngay lần đầu (chưa cuộn), cách thanh tab 9.6 px ở 320 × 640 và 34.0 px ở 390 × 844.

Các thay đổi không đổi logic chấm điểm, lưu tên, lời mời, quyền đồng ý, ngân sách hay quy trình phát hành.

Riêng mục 6: [cận cảnh 390 px](390-6-chi-tiet.webp) · [cận cảnh 1.280 px](1280-6-chi-tiet.webp); cả hai thẻ cùng xuất hiện để thấy nhãn và mã nội bộ trước/sau.

### Kiểm lại sau khi nhập `origin/main`

Đối chiếu cập nhật cho các màn giao hồ sơ và cài đặt sau khi nhập `b662d6ae` (PR Hồ sơ #263). Bên trái là `b662d6ae`, bên phải là nhánh đã nhập main. Cả chín mục được đo lại ở đủ 78 trường hợp, không đổi ngân sách.

| Mục | 390 px | 1.280 px |
|---|---|---|
| 1–2. Tên hiển thị và căn giữa nút | [Mở ảnh](390-1-main-b662.webp) | [Mở ảnh](1280-1-main-b662.webp) |
| 3. Khoảng cách Quay lại | [Mở ảnh](390-2-main-b662.webp) | [Mở ảnh](1280-2-main-b662.webp) |

### Hai chỉnh sửa sau khi duyệt ảnh

Camera Quyền riêng tư dùng cùng bộ pastel với micro. Mai trang trí trong tiêu đề **Thêm bạn**, giữa chữ và chuỗi ngày; ảnh có alt rỗng. Bên trái là bản trước chỉnh `4288865c`, bên phải là bản sửa. Số chuỗi ngày là dữ liệu tài khoản thử, không đổi cách tính.

[320 px](cam-mai-320.webp) · [390 px](cam-mai-390.webp) · [1.280 px](cam-mai-1280.webp)

Chromium + Gateway PGlite đạt 6/6 (VI/EN × 3 kích thước). Thanh cao lần lượt 72,5 / 74,94 / 114,47 px trước và sau. Mai cao 56–64 px, không đè chữ; viền nâu và hai màu pastel đúng mẫu ở từng cỡ. Build/typecheck UI + Host đạt, 277 Vitest (UI, Learner, ca Thêm bạn) + 41 kiểm thử script, 55/55 giới hạn kích thước; không nới trần và không đổi quyền hay luồng lời mời. Không phát hành.
