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

## Đã kiểm
- mobile: `tsc --noEmit` 0 lỗi, jest 83 bộ / 861 ca đạt, 5 bỏ qua.
- mfe-social 289/289. mfe-learner 277/280 khi chạy song song, 3 ca đỏ chạy riêng thì đạt (chập chờn theo giờ).
- `lint:boundaries` 0 vi phạm. `size` đạt (mở Tin nhắn lần đầu 66,87/67,3 kB).
- e2e pixel-7: friends, ban-be-*, welcome, a11y đạt. Chụp ảnh trước/sau bản web 412x915.

## Chưa kiểm
- Máy thật, ảnh app React Native trên giả lập, e2e toàn bộ (để CI chạy).
