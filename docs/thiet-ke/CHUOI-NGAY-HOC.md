# Cảnh thả diều: khi nào hiện chuỗi ngày học?

**Phạm vi:** đối chiếu `main` tại `c24f2c1` với [PR #202, bản `0e04874`](https://github.com/PhiHungVo00/CuTit/pull/202). Mục “Mở rộng” là đề xuất, không phải tính năng đã bật.

## Quy tắc của #202

Cảnh diều nhắc người học về **chuỗi hiện có** khi họ nhận XP dương đầu tiên trong ngày qua một màn được hỗ trợ. Đây không phải huy hiệu mới. Một người học đã có thể nối chuỗi trước khi xong bài: [đồng hồ học](../../apps/host-shell/src/study/useStudyTimer.ts) ghi thời gian theo nhịp 15 giây và khi rời màn. [Luật chuỗi](../../packages/state/src/gamification.ts) tính ngày có thời gian học, XP hoặc ngày được đóng băng. Vì thế dùng “7 ngày liên tiếp”, không nói “bạn vừa tăng từ 6 lên 7”.

| Điểm vào | Điều kiện và cách ghi hiện có | Cảnh diều trong #202 |
|---|---|---|
| [Bài học](../../apps/mfe-path/src/screens/LessonScreen.tsx) `/bai-hoc/:lessonId` | Bài mở được, kết thúc qua `SessionRunner`, gọi `completeLesson`. | Có ở trang kết quả nếu đủ điều kiện bên dưới. Không hiện khi thoát giữa bài. |
| Tình huống rẽ nhánh trong bài học | Cùng đường dẫn; kịch bản hiện được phép mở, `LessonDialogue.onDone` ghi bài một lần; nút xem tổng kết chỉ mở kết quả. | Có khi xem tổng kết nếu đủ điều kiện. Không phát lại âm kết thúc. Khác màn nhập vai bên dưới. |
| [Kiểm tra vượt unit](../../apps/mfe-path/src/screens/TestOutScreen.tsx) `/kiem-tra/:unitId` | Bộ kiểm tra mở được, có câu hỏi, độ chính xác đạt ngưỡng `TEST_OUT_PASS` (80%); `passTestOut` trả 30 XP. | Có nếu đủ điều kiện. Trượt, hủy hay chưa đạt ngưỡng thì không. |
| [Ôn tập](../../apps/mfe-path/src/screens/ReviewScreen.tsx) `/on-tap` | Ôn thẻ: thẻ cuối ghi `reviewXp` dựa trên số thẻ Khó/Nhớ. Luyện lỗi gần đây hoặc thanh yếu: cuối lượt ghi `lessonXp`. Cả hai dùng `addXp`. | Chưa có. Nếu đã nhận XP tại đây, bài học sau cùng ngày không ăn mừng thay. |
| [Nhập vai qua Gateway](../../apps/mfe-conversation/src/roleplay/RoleplayScreen.tsx) `/nhap-vai?kb=…&bai=…` | Chỉ ghi bài nếu `bai` trỏ tới bài có kịch bản khớp và có ít nhất một lượt hội thoại hoàn tất. Không đòi hoàn tất tất cả nhiệm vụ. Nhập vai tự do không ghi XP bài học. | Chưa có. Chỉ mở cuộc trò chuyện, gửi tin hoặc nhận phản hồi không phải tín hiệu phát cảnh. |
| Trang chủ, hồ sơ, bạn bè, quản trị, landing | Đọc tiến độ, nhắc học, hiển thị thông báo hoặc thao tác quản trị. | Không phát khi mở trang, tải lại, khôi phục hay nhận cập nhật. Không công bố xếp hạng hay sự kiện nhóm. |

**Điều kiện chung:** cùng ngày theo giờ máy, trước khi ghi chưa có XP trong bộ nhớ và bản lưu. Sau lần ghi sẵn có, điểm nhận phải dương và đúng bằng tổng XP ngày đọc lại từ kho trên máy. Màn kết quả chỉ hiện khi dấu thời gian còn khớp với bản ghi bài hoặc unit và chuỗi lớn hơn 0. Nếu không đọc/ghi được, bỏ cảnh nhưng không ngăn học. Không phải xác nhận của máy chủ hay cam kết phát đúng một lần trên nhiều máy cùng lúc.

**Nhịp hình:** người học thấy kết quả và có thể bấm đi tiếp ngay. Diều lướt nhẹ ngày thường; ở bội số của 7 và các ngày 30, 100, 365 thì thêm mặt trời và sao. Cả hai mức đều có tranh tĩnh khi giảm chuyển động từ app hoặc hệ điều hành. Huy hiệu đã có vẫn do [Motivation](../../apps/mfe-path/src/motivation/Motivation.tsx) quản lý, không đổi cờ đã xem. Tham khảo cách [Duolingo chọn mốc để nhấn mạnh](https://blog.duolingo.com/streak-milestone-design-animation/); hình và nhịp chuyển động dùng riêng cho Cu Tít.

## Mở rộng không cần thay đổi máy chủ

1. **Ôn tập trước.** Chỉ xử lý ở lần chấm thẻ cuối hoặc lúc kết thúc lượt luyện, tuyệt đối không gọi `addXp` lần hai. Giữ nguyên số liệu và giao diện hiện có nếu lượt ôn cho 0 XP. Khác bài học, `addXp` không lưu mã bài và thời điểm hoàn thành: chỉ so số XP tăng là chưa đủ. Trước khi bật, kiểm được rằng chính lượt ở màn này đã ghi, phiên người học chưa đổi, không có lần ghi xen kẽ và kho đã lưu đúng. Nếu còn mơ hồ, giữ kết quả hiện tại, không phát cảnh.
2. **Nhập vai sau.** Không tạo yêu cầu AI để lấy tín hiệu. Dùng lại đúng lần `completeLesson` đã có, giữ điều kiện kịch bản và lượt hội thoại. Kiểm lại màn, phiên và ngày sau khi nạp mô-đun bất đồng bộ; chặn nhấn kết thúc hai lần, không hiện cảnh từ lượt đã hủy hay màn đã rời. Không đưa dữ liệu hội thoại vào hoạt ảnh.
3. **Ghép kỹ thuật.** Chia sẻ phần hiển thị thuần ở gói giao diện nếu cần dùng ở hai ứng dụng con. Giữ quy tắc tính điểm trong [kho tiến độ](../../packages/state/src/progress.ts), không nhập chéo màn hình. Chỉ giữ trạng thái trình bày trong lượt vừa xong, không thêm cờ XP bền vững, API hay quyền mới. Khi không chứng minh được lần ghi thành công, không mở rộng cảnh sang nhánh đó.
4. **Điều kiện mở từng nhánh.** Dùng dữ liệu giả lập: kiểm lần đầu/lặp lại, qua nửa đêm, ngày đóng băng, XP bằng 0, mất mạng, kho bị chặn, hai thẻ trình duyệt, đổi người học, bấm kép và rời trang lúc đang chờ. So sánh XP, huy hiệu, lịch ôn và số lần ghi trước/sau; không để khác. Kiểm VI/EN, màn hẹp 320 px và desktop, thao tác bàn phím, đi tiếp ngay và cả hai cách giảm chuyển động. Giữ riêng clip trước/sau và kết quả kiểm từng nhánh; chỉ mở khi đạt.
