# Thiết kế lại màn Thông tin nhóm kiểu Messenger (issue #596)

- Người làm: phiên Claude điều phối; agy (gemini-helium-high, chỉ sửa tệp) viết mã.
- Làm gì: đầu màn có ảnh + tên nhóm + số thành viên, hàng nút nhanh, bấm thành viên mới hiện thao tác, báo cáo và rời nhóm mở bảng riêng. Web và app React Native.
- Tệp: `apps/mfe-social/src/groups/`, `apps/mobile/src/friends/GroupInfoScreen.tsx`, `GroupSheet.tsx`, chuỗi và test đi kèm.
- Quản trị: không thêm năng lực mới nên không cần màn quản trị.
- Đã kiểm: tsc mfe-social và mobile; vitest mfe-social 279/279; jest mobile groupInfo, socialChat, w583.
- Chưa kiểm: thiết bị thật.
