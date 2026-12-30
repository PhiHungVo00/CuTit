# 2026-12-28 — Chẩn đoán auth Debug Simulator iOS RN

## Phạm vi

- Nền #413 tại commit 985ab985. Lượt macOS thực tế trước: bài tập remote đạt; sau nhập hai ô và chạm nút đăng ký thật thì thông báo lỗi chung. Cờ AX tên nhập không khớp nguyên văn không đủ chứng minh lỗi xác thực.
- Chỉ bật chẩn đoán Keychain mã OSStatus số và thao tác cố định khi DEBUG + TARGET_OS_SIMULATOR và XCUITest chủ động bật môi trường riêng. Không đổi thao tác Keychain, ký app, lưu trữ, luồng đăng ký/đăng nhập, màn hình, timeout hay các điều kiện đạt; không in query, tên, giá trị hoặc dữ liệu phiên.
- Chẩn đoán thất bại CI: lọc đúng dòng Gateway thử auth operation/status, kiểm đọc-only sự tồn tại của entitlement, lọc subsystem/category Keychain và allowlist chính xác thao tác + số; không công bố file log hoặc kết quả XCTest. Cờ đối chiếu username sau trim/lowercase bổ sung chỉ quan sát, không làm điều kiện đạt.
- Không thêm lần gọi provider, không dùng account thật, không thêm app Swift. Gateway local thử dùng fixture cô lập của nhóm RN #413, không tạo đăng ký probe độc lập.

## Kiểm chứng

- Kiểm cấu trúc YAML, Bash và bộ lọc chẩn đoán bằng dữ liệu tổng hợp. Chưa có Xcode/macOS trên môi trường cloud Linux để biên dịch hoặc chạy XCTest; cần CI macOS thực tế. Không suy diễn nguyên nhân từ dấu hiệu ký hoặc cờ AX.
