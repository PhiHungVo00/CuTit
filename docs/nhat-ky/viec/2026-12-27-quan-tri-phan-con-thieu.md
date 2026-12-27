# Trang quản trị: làm nốt phần còn thiếu (issue #454)

Claude điều phối; Codex và agy (Gemini) viết.

## Đã làm
- Soạn bài: đưa chương vào lộ trình, ngừng/bật lại chương và bài, gắn kịch bản nhập vai, chọn mục xưng hô/phương ngữ từ kho đã duyệt.
- Màn "Tiếng đọc": độ phủ theo chương/loại/miền và hàng chờ nghe duyệt.
- Ghép câu: câu soạn mới bật được ở màn Ghép câu; Gateway chấm theo bản đã phát hành.
- Công tắc và trần mới (Live video, gọi bạn bè, camera học, ảnh chat, nhóm, nhịp chat, mời bạn, góp ý, thư, đăng nhập).
- Số liệu còn thiếu, chạy lại việc nhập bị lỗi, ô sức khỏe máy chủ.
- Chữ trang tài khoản bị khóa và trang hướng dẫn xóa tài khoản sửa được (gửi ở trường riêng `extraAppPages` để app cũ không vỡ).
- Sửa theo lượt rà: lọc chương/bài ngừng khỏi gói phát hành, huy hiệu không tự trao cho chương rỗng, giới hạn đăng nhập áp cả Google, đường sức khỏe cần quyền.

## Đã kiểm
- `pnpm build` 22/22; `lint:boundaries` 0 vi phạm; size-limit không vượt.
- `pnpm test`: còn đỏ trên máy Windows là `backup-azure` (thiếu `pg_dump`) và `CallScreen.live` khi chạy đồng loạt (chạy riêng 24/24).

## Chưa làm / chưa kiểm
- Chưa nghe duyệt bằng tai trên trình duyệt, chưa phát hành nội dung thật, chưa thử APK.
- Chạy lại việc nhập giữ transaction trong lúc ghi tệp (kế thừa từ đường nhập cũ).
- Báo cáo hồ sơ/nhóm/cuộc gọi (tính năng mới cho người học), đường cao độ mẫu: chưa làm.
