# Làm gọn thao tác kết bạn (web và app React Native)

Issue #639, nhánh `claude/project-thread-x8l0i7`. Người yêu cầu: chủ dự án ("phần kết bạn 2 cả app và web thao tác bị cồng kềnh").

## Đã làm
- Thẻ mã mời: bỏ tiêu đề và đoạn gợi ý. Chưa có bạn thì còn một nút đậm "Gửi link mời" và nút chữ "Có mã mời?". Đã có bạn thì một hàng hai nút phụ.
- Màn tìm bạn: lời mời đến, ô tìm, người có thể quen, rồi một hàng đóng "Ai tìm được mình?" chứa cả hai công tắc.
- Dòng người dùng gọn: ảnh, tên, nút chính, nút ✕ (vùng chạm 44px, có nhãn trợ năng).
- App React Native làm cùng thiết kế.
- Không thêm năng lực mới nên không cần phần quản trị.

## Tệp
`apps/mfe-social/src/friends/`, `apps/mfe-learner/src/friends/`, `apps/mobile/src/friends/`, `apps/mobile/src/i18n/social.ts` cùng test và 3 ca e2e.

## Ai viết
agy CLI (Gemini Helium high, chế độ chỉ sửa tệp). Codex bị chế độ tự động chặn chạy không sandbox nên chuyển sang agy. Claude sửa test và rà.

## Vòng sửa theo rà mã (commit 741019a8)
`/code-review high` tìm 10 điểm, đã sửa bằng agy: công tắc quyền riêng tư trên app giữ nguyên giá trị khi đóng mở; ẩn hàng quyền riêng tư khi không có công tắc; giữ danh sách lời mời khi tải lại; lỗi hiện ngay trong thẻ; khoảng cách nút 8px; "Hủy lời mời" hiện thành chữ; thẻ mã ghi "Dùng một lần"; giữ tiêu đề ẩn cho trình đọc màn hình; xóa chuỗi và CSS thừa.

## Đã kiểm (sau vòng sửa)
- mobile: `tsc --noEmit` 0 lỗi, jest 864 ca đạt, 5 bỏ qua (sau đó chỉ sửa kiểu trong test, chạy lại 3 bộ 32/32).
- mfe-social 291/291. mfe-learner 279/280, 1 ca AvatarEditor chập chờn (không đụng tệp này).
- `lint:boundaries` 0 vi phạm, `size` đạt.
- e2e pixel-7 (build bật chat) ban-be*, friends, welcome, a11y: 73/73.
- Ảnh trước/sau bản web.

## Chưa kiểm
- Máy thật, ảnh app React Native trên giả lập, e2e toàn bộ (để CI chạy).
