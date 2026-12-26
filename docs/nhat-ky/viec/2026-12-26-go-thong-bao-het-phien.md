# 26/12/2026: gỡ dòng "Phiên đăng nhập đã hết hạn" sau khi đăng nhập lại (#433)

**Lỗi:** thông báo lưu trong localStorage, chỉ mất khi bấm nút ngay trên dòng đó. Đăng nhập bằng đường khác thì dòng vẫn còn.

**Sửa:** `apps/host-shell/src/account/bootstrap.ts`, khi phiên báo `signed-in` / `merged` / `recovered` thì gỡ `signedOut` hoặc `mergedElsewhere`. Không đụng `accountLocked`, `accountDeleted`. Không đổi chữ, bố cục.

**Ai làm:** agy `gemini-helium-high` (chỉ sửa tệp) viết, Claude rà và chạy test. OpenCode và agy Sonnet hết lượt.

**Đã kiểm:** test mới `bootstrap.notice.test.ts`: mã cũ đỏ 6 ca, mã mới `src/account` + `src/notice` xanh 25/25.

**Chưa kiểm:** chưa thử trên trình duyệt hay máy Android với đăng nhập thật.

**Lưu ý:** cùng tệp `bootstrap.ts` còn thay đổi chưa commit ở nhánh `claude/project-thread-qqu1vn` (đồng ý dùng AI dự phòng); chủ dự án chọn sửa trước, việc kia có thể phải gộp thêm.
