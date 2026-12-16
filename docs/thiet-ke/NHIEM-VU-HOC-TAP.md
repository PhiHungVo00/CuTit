# Nhiệm vụ học tập: một việc rõ mỗi ngày, một bước chung mỗi tuần

Thiết kế tham chiếu Duolingo, không sao chép màn hình, tài sản, bảng xếp hạng hay mô hình trả phí. Màn hình thử dùng Cu Tít, không thêm tab và không bật mặc định.

## Học từ Duolingo

- [Core tabs redesign](https://blog.duolingo.com/core-tabs-redesign/) làm thống nhất tiêu đề và cấp bậc, đưa mục tiêu và thanh tiến độ lên trước trang trí. [Year in Review 2026](https://blog.duolingo.com/2026-year-in-review/) nói rõ Practice được làm lại để quay lại phần đã học dễ hơn. Cu Tít nên dùng lại nền, chữ, linh vật, đích đến và nút sẵn có, không đặt chung một tờ hướng dẫn to trên mọi màn.
- [Time Spent Learning Well](https://blog.duolingo.com/time-spent-learning-well/) minh họa nhiệm vụ ngày theo bài/độ chính xác và mục tiêu tháng theo nhiệm vụ thay vì lấy XP thuần. Chọn việc vừa sức, đúng việc học; không tối ưu theo phút mở app.
- [Friends Quests](https://blog.duolingo.com/friends-quests/) hướng vào mục tiêu đóng góp chung theo tuần và cho tắt. [Friend Streak](https://blog.duolingo.com/friend-streak/) là cơ chế khác: cả hai học hằng ngày. [Gợi ý cho người học hướng nội](https://blog.duolingo.com/introvert-language-learning-tips/) cho thấy cần có lối học một mình, không buộc tham gia phần xã hội.

## Cu Tít có gì và còn thiếu gì?

| Mặt | Đã có | Không trộn / bước tiếp |
|---|---|---|
| Học hằng ngày | Lộ trình có bài thật, tổng kết, giải thích lỗi rồi làm lại cuối bài. Streak/đóng băng, mục tiêu phút và nhắc tùy chọn. | Mục tiêu phút là nhắc nhịp học, không phải nhiệm vụ. Thử một nhiệm vụ kết thúc một bài: thanh 0/1 → 1/1, không phải bấm nhận hay nhận thêm XP. |
| Ôn tập | Thẻ đến hạn SM-2, bài luyện từng kỹ năng, lượt sửa lỗi. | Không chuyển các lỗi đang làm xuống một nhiệm vụ khác, không cộng khi chỉ mở trang. Giữ lối vào Luyện tập. |
| Tuần cá nhân | Tổng kết tuần dựa trên dữ liệu tiến độ trên thiết bị và đối chiếu tuần trước. | Bản kế tiếp có thể dùng một mục tiêu học ít nhất 3 ngày có bài xong, không dùng số phút mở app hay bắt buộc 3 ngày liền. Chưa làm badge/thưởng. |
| Tuần cùng bạn | Đã có mục tiêu theo cặp cùng góp phút (xem `FriendQuestSchema` và thẻ Bạn bè), có thể thay mục tiêu. | Không thêm bản sao. Nếu mở rộng sang đếm bài học, thay loại mục tiêu trong thẻ đang có; cả hai chọn đồng ý. Chăm chỉ/chuỗi cặp thuộc luồng #212 và đứng riêng. |
| Đấu 1–1 | #173 + #215: lời mời trực tiếp, cùng 5 câu đã duyệt, chỉ xem điểm khi cả hai nộp, tắt mặc định. | Đây là cuộc đấu riêng, không dùng kết quả làm XP hay công bố tên, không tự ghép cặp. |
| Sự kiện nhóm | #178: thử từ vựng cho một nhóm riêng, người soạn và duyệt độc lập, người học xác nhận, điểm chỉ biết qua bí danh, tắt mặc định. | Cọc lịch/giờ trình bày riêng; không đổi quyền nhóm hay trộn vào nhiệm vụ cặp. Nếu tắt/quyền thay đổi thì ngừng đọc bảng cũ. Đừng suy bản thử thành đã phục vụ thật. |

## Lát cắt thử 1: một bài hôm nay

- Thẻ trong Tiến độ học dưới phần nhịp học; cùng lộ trình hiện tại. Chuyển sang lộ trình qua CTA nhẹ và vẫn giữ ôn đến hạn ở chỗ riêng. Cờ build `VITE_DAILY_QUEST_PREVIEW=true` chỉ cho bản thử.
- Mốc theo ngày địa phương giống bộ đếm đã có. Bản bật cờ đánh dấu một mốc ngày cục bộ khi bài trong lộ trình có câu trả lời và đi tới tổng kết; bản tắt không ghi dấu. Cả hai bản giữ nguyên XP/streak, tổng kết bài/ngày cũ và nhắc học. Dấu không dùng chung, không điền theo lịch sử, không nâng phiên bản bộ nhớ hay migration, được xóa khi đổi/xóa tài khoản cùng tiến độ. Lượt rỗng, chỉ mở màn, phút học, XP vượt cấp hoặc điểm quiz không thể làm sáng thẻ. Học lại được tính nếu học thật, thanh tối đa 1/1.
- Thẻ phản ánh trạng thái nếu đã học trên bản xem thử rồi mới mở; bài học trước khi bật bản thử không được điền lại. Ngày đổi tự làm mới, bao gồm quay lại từ nền. Đổi tài khoản dùng luồng đặt lại tiến độ hiện có. Dữ liệu hôm nay trên máy khác không tự làm sáng thẻ. Không bổ sung dữ liệu cá nhân, thông báo, theo dõi, cấp huy hiệu hay API.
- Thử tiếng Việt/Anh, bàn phím, màn 320–1440, dữ liệu rỗng/đã học/đổi ngày, thực sự làm bài rồi kiểm tra thẻ, và bản cờ tắt không lộ thẻ.

## Phạm vi đề nghị sau thử nghiệm (chưa triển khai)

1. **Tuần riêng:** Một nhiệm vụ 3 ngày có bài xong, dùng lịch địa phương đã công khai, chỉ hiển thị so với mình; nếu chưa đủ dữ liệu thì nói chưa đủ và không gán lại lịch sử. Sau thử nghiệm mới cân nhắc thêm một mục tiêu sửa lỗi đúng.
2. **Cùng bạn:** Cho chọn cùng góp bài hoặc giữ mục tiêu phút trên thẻ tuần đã có. Yêu cầu cả hai chủ động đồng ý; rút đồng ý/dừng kết bạn/chặn → hết chia sẻ, không gọi xem dữ liệu đã ẩn. Chốt cặp và mốc tuần khi đồng ý, không đổi ghép/công bố giữa vòng. Khởi đầu hai người, không tự ghép, không mời danh bạ, không nhắc ép buộc. Nếu một bạn không học, hiển thị tiến độ chung với giọng trung tính, không bêu tên.
3. **Bằng chứng dùng chung:** Chỉ nối mục tiêu bài học qua bằng chứng hoàn thành đáng tin đang dùng cho Chăm chỉ hoặc một hợp đồng riêng đã duyệt, sau khi kiểm idempotency, ngoại tuyến và xóa tài khoản; không chấp nhận điểm do trình duyệt tự báo để xếp hạng. Chỉ chia sẻ tổng đóng góp của cặp, không chia danh sách bài, giờ học hay dữ liệu âm thanh. Cho phép quy đổi múi giờ mà không tính lại vòng đã chốt.
4. **Cuộc thi:** Không cộng XP thưởng/in đậm top như bảng công khai. Admin nhóm và đấu 1–1 giữ nguyên mức chia sẻ và kiểm thử riêng; không nối ảnh thật với bí danh bảng nhóm.

### Chạy bản xem thử

Dùng Gateway thử cục bộ, không trỏ tới dữ liệu thật. Đặt `VITE_DAILY_QUEST_PREVIEW=true` khi chạy Host Shell hoặc build bản kiểm; không đặt biến này trong bản thông thường. Vào **Hồ sơ → Tiến độ học**. Làm một bài trong lộ trình, quay lại sẽ thấy 1/1. Kiểm thử Playwright của repo: `apps/host-shell/e2e/daily-quest.spec.ts` (chạy riêng hai lần cờ bật và tắt); test đơn vị kiểm ngắt qua nửa đêm, không nhận XP/phút/vượt cấp, và không mang trạng thái sang tài khoản khác.
