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
- Lượt bàn giao ban đầu còn giữ transaction lúc nhận tệp thử lại; đã xử lý ở phần 28/12 bên dưới.
- Báo cáo hồ sơ/nhóm/cuộc gọi (tính năng mới cho người học), đường cao độ mẫu: chưa làm.

## Bàn giao kiểm thử E2E (27/12)
- Giữ lại hai sửa kiểm thử chưa commit từ Claude trong `apps/admin/e2e/content.spec.ts`: dung sai viewport 0,1% cho sai lệch làm tròn dưới 1px (vẫn kiểm tra focus, vị trí cuộn và bàn phím); cập nhật số nút điều hướng 15/16 tương ứng mục Tiếng đọc mới, khớp kiểm thử `App.test.tsx`.
- Đã đối chiếu mã và log CI của chính PR #465; không sửa giao diện hay bỏ ca kiểm thử. E2E cloud đang được kiểm lại độc lập, chưa xác nhận CI của commit bàn giao xanh. PR còn xung đột với main; chưa gộp, chưa cập nhật máy chủ.


## Hoàn tất phần bàn giao (28/12)
- Hợp nhất main: giữ kênh ép cập nhật App React Native cùng các công tắc và hạn mức bổ sung. Không đổi thiết kế sáng; giữ kiểm tra thiếu nguồn AI Chat/Vision đã có trên main và các công tắc camera/ảnh chat.
- Dùng chung trần nhận tệp (5 lượt mỗi người, 25 lượt toàn instance) cho nhập mới và thử lại, đệm tệp cục bộ có giới hạn ngoài khóa kho. Kiểm lại hàng chờ, định dạng, trạng thái việc cũ, hạn mức AI và dung lượng trong giao dịch; chỉ chốt job mới, dấu thử lại và audit cùng nhau, dọn tệp dù thất bại/ngắt.
- Sửa cách bỏ dấu gạch chéo cuối URL client quản trị bằng vòng lặp tuyến tính (CodeQL #3), giữ nguyên các phần đường dẫn và cookie.
- Kiểm cloud trên cây đã hợp nhất với main sau #483: build các phụ thuộc, Gateway và admin đạt; API client 26/26 (gồm 6 dạng URL); admin 59/59 (gồm kênh RN); Gateway 32/32 (5 ca tải chậm cũ, 3 ca thử lại mới: phát hành khi tải chậm + 507 kiểm lại dung lượng, trần chung/ngắt, hai lượt thử đồng thời 202/409 với một audit). Hai E2E trình duyệt đã đạt đúng kiểm tra cuộn/focus/nháp và menu VI/EN; giữ nguyên timeout và xác nhận.
- Ảnh chụp bản build thật dùng dữ liệu thử nghiệm: nền sáng dù hệ thống ở chế độ tối, đủ công tắc mới, có kênh RN, màn 390px không tràn ngang. Băm gói mang sẵn khớp release.json v0 (4/4 kiểm thử snapshot), không tăng phiên bản nội dung.
- Chưa gộp main, chưa triển khai Gateway hay phát hành nội dung thật. Cần CI đầy đủ trên đúng đầu PR mới và duyệt trước khi gộp; báo cáo hồ sơ/nhóm/cuộc gọi, đường cao độ mẫu và nghe duyệt thật vẫn là việc riêng.
