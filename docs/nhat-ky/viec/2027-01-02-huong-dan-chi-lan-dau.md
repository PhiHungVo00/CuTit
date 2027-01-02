# Hướng dẫn chỉ hiện ở lần đầu mở app (web và app React Native, #654)

- Nguyên nhân: mỗi màn hướng dẫn có một cờ riêng, và nút "Tạo tài khoản" ở màn chào không đánh dấu hướng dẫn Học, nên hướng dẫn hiện lại ở các lần mở sau.
- Sửa (Codex viết, đã rà): một dấu "đã mở lần đầu" cho cả máy, lưu trước khi hiện. Máy đã có dữ liệu hoặc phiên đăng nhập thì coi là đã dùng. Bấm "?" hoặc Trợ giúp vẫn xem lại được.
- Đã kiểm: mobile `tsc`, jest (957 đạt, 5 bỏ qua); web `tsc`, build, vitest 538 + 66 test script; Playwright Pixel 7 31 đạt, 4 bỏ qua.
- Chưa kiểm: thử trên điện thoại thật sau khi dựng lại (làm tiếp trong cùng PR).

> 2/1/2027: phần web được tách khỏi #655 sang nhánh/PR riêng.
