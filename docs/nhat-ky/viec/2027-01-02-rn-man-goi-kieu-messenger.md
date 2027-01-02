# RN: màn gọi giữa hai người theo bố cục Messenger/Zalo

- Yêu cầu chủ dự án (2/1/2027): màn gọi trên điện thoại "bị kì", cần giống cách Messenger/Zalo bố trí. Chỉ sửa app, không sửa web.
- Làm (Codex): thoại và video chung một khung; tên + đồng hồ cuộc gọi ở trên; video người kia toàn màn, hình mình ở góc trên phải; một hàng nút tròn ở đáy gồm cả Kết thúc; bỏ dòng Gửi/Nhận. Giữ màu, chữ, biểu tượng Cu Tít; không chép tài sản của Messenger/Zalo. Không đổi báo hiệu hay luồng xin đồng ý.
- Kèm: sửa chữ "bên dưới" → "bên trên" ở màn Thêm bạn (agy).
- Tiếng "tút tút" lúc thử là micro giả của Chrome trên PC thử, không phải app.
- Đã kiểm: `tsc --noEmit` sạch; `jest` 95 bộ, 950 đạt, 5 bỏ qua.
- Máy thật (app QA, máy chủ thử trên PC): màn chuẩn bị, gọi thoại, gọi video đúng bố cục; phát hiện và sửa cảnh báo mạng đè lên hàng nút.
- Chưa kiểm: máy chủ thật, 4G/TURN, cỡ chữ lớn trên máy, màn cuộc gọi đến trên máy.
