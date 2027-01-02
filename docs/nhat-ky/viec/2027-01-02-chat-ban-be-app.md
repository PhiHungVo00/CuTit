# App React Native: chat và bạn bè theo phác thảo đã duyệt (#674)

Phiên Claude; agy (Gemini Helium high, chỉ sửa tệp) viết mã, Claude rà và chạy kiểm.

- Thanh soạn tin: một nút kẹp giấy gộp Ảnh và Tệp. Bong bóng hai bên khác màu. Khung đang ghi âm có đồng hồ, sóng, Hủy/Gửi. Menu "..." là bảng trượt từ dưới.
- Bạn bè và Thêm bạn sắp lại theo phác thảo.
- Gọn: bỏ lối trùng ở cuối Tin nhắn, gộp hàm làm sạch mã mời, xóa style chết, đưa chuỗi gán cứng vào i18n. Giữ nguyên xác nhận trước khi chặn và xóa bạn.
- Đã kiểm: `tsc`, Jest 979 đạt, `lint:boundaries`. Chưa kiểm: trên điện thoại/giả lập, iOS.
- CI `ios-smoke` đỏ khi xóa ô tên đăng nhập (cũng đỏ y hệt ở nhánh quản trị, cùng ảnh runner với lượt xanh): bài thử chỉ xóa một lần. Sửa `.github/rn-ios/RnStartupTests.swift` cho xóa tối đa 3 vòng, vẫn bắt buộc ô trống. Chưa biên dịch được trên Windows, CI kiểm.
