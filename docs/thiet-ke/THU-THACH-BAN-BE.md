# Thử thách từ vựng giữa hai bạn

**Bản thử cục bộ, mặc định tắt.** Không có bảng xếp hạng công khai, không cộng XP, không đổi tiến độ khóa học hay bảng Chăm chỉ. Mục tiêu là để hai bạn cùng làm một đề vào hai thời điểm khác nhau, kể cả khi không cùng trực tuyến.

## Người chơi thấy gì?

Trong **Bạn bè**, chọn một người đã kết bạn, bấm **Mời cùng chơi**. Người kia vào cùng màn hình và bấm **Nhận lời** hoặc **Từ chối**. Bấm **Cập nhật** để xem trạng thái mới; không gửi thông báo đẩy. Sau khi nhận lời, mỗi người làm năm câu chọn nghĩa tiếng Anh rồi nộp một lần. Lựa chọn chưa nộp không lưu trên máy: đổi bạn hoặc tải lại thì làm lại từ đầu. Nếu mất mạng lúc nộp, bấm **Cập nhật** để xem máy chủ đã nhận chưa trước khi thử lại.

Khi chỉ một người nộp, không bên nào thấy điểm. Khi đủ hai lượt, mỗi bên thấy hai số câu đúng và kết quả thắng, thua hoặc hòa, không thấy câu bạn chọn. Trước lúc đủ hai bài, một bên có thể hủy hoặc rút lui. Hạn 24 giờ tính từ lúc mời, không đặt lại khi nhận lời hoặc đóng vòng. Sau hạn, cập nhật danh sách để mời lại.

## Quy tắc ở Gateway

- Chỉ đăng ký API khi cả `CHAT_ENABLED` và `FRIEND_CHALLENGES_ENABLED` bật. Host chỉ nạp thẻ khi mở lối vào chat và `VITE_FRIEND_CHALLENGES_ENABLED=true`. Tắt cờ không xóa ngay vòng chưa hết hạn; lượt dọn định kỳ vẫn xử lý phần còn lại.
- Xác định người xem từ phiên đăng nhập. Đọc mới điều kiện chat của cả hai: tài khoản không phải khách, đã khai đủ tuổi, đã đặt tên người dùng, không bị khóa hay chờ xóa. Kiểm quan hệ bạn bè và chặn hai chiều. Việc khai tuổi không phải xác minh danh tính.
- `GET /v1/friend-challenges` chỉ trả vòng còn hạn của người gọi. `POST /v1/friend-challenges/:friendshipId` nhận `invite`; `accept`, `decline` kèm `roundId`; `submit` kèm `roundId` và `answers` (năm chỉ số 0–3). Không nhận điểm, ID người chơi hay phiên bản đề từ trình duyệt.
- `friend_challenges` giữ một dòng mỗi quan hệ. Khi mời, chốt phiên bản `content_releases` mới nhất cùng đề, thứ tự lựa chọn và đáp án ở máy chủ. Chỉ lấy từ có `reviewed: true`, loại từ hoặc nghĩa trùng, không dùng bản nháp hay AI. Không đủ từ thì từ chối tạo vòng. Phát hành hoặc quay lại bản trước không đổi đề đang làm.
- Khi ghi, khóa cặp người dùng theo thứ tự chung với thao tác chặn, đọc lại quan hệ và khóa dòng quan hệ và vòng hiện tại. Từ chối lệnh sai vòng, quá hạn hoặc tự nhận lời. Gửi lại cùng lời mời đang chờ, nhận lại vòng đã nhận, đóng lại vòng đã đóng hay nộp lại chỉ trả trạng thái; không đổi đề, hạn hoặc điểm đã ghi. Chỉ lưu số câu đúng của mỗi bên, không lưu lịch sử lựa chọn. Rút lui xóa hai số điểm. Hủy kết bạn, chặn hoặc xóa hẳn tài khoản xóa cả dòng theo khóa ngoại.
- **Vòng 24 giờ, dọn không cần người dùng trở lại.** API không hiển thị vòng đã hết hạn. Gateway dùng chung bộ hẹn giờ dọn tài khoản: lần đầu sau 60 giây, rồi mỗi giờ xóa dòng đã hết hạn theo chỉ mục. Khi Gateway và DB chạy bình thường, vòng được xóa ở lần quét kế tiếp (dự kiến trong 25 giờ kể từ lúc mời). Nếu gián đoạn, lần quét thành công tiếp theo sẽ dọn bù. Khi tắt tính năng, chỉ dò bảng một lần nếu trống; nếu còn dữ liệu cũ thì dọn đến khi hết rồi ngừng truy vấn. Đây là thời hạn trên bảng hoạt động, không phải cam kết xóa khỏi bản sao lưu.
- **Triển khai riêng:** migration thêm bảng `0016_friend_challenges` chạy khi Gateway mở DB, kể cả khi API tắt. Phải duyệt triển khai, sao lưu và kiểm thử khôi phục trước khi chạm DB thật. Nếu quay về Gateway cũ, cần dọn các dòng còn lại theo cùng thời hạn vì bản cũ không biết bảng này. Không bật chỉ vì đã gộp mã.

Mã: [contract](../../packages/contracts/src/api/friendChallenge.ts), [Gateway](../../apps/gateway/src/services/social/friendChallenges.ts), [giao diện](../../apps/mfe-learner/src/friends/ChallengePanel.tsx), [E2E](../../apps/host-shell/e2e/friend-challenges.spec.ts).

## Kiểm chứng trên máy phát triển

Đã cài phụ thuộc theo README và Chrome. Dùng phiên shell thử không có biến kết nối DB thật hay khóa nhà cung cấp. Các lệnh dưới chạy từ thư mục gốc, chỉ với PGlite tạm và tài khoản giả. Chạy hai cấu hình riêng vì cờ Host được đóng vào lúc build.

```bash
unset TEST_DATABASE_URL DATABASE_URL GEMINI_API_KEY LLM_CHAIN
export CHAT_ENABLED=true
unset VITE_CHAT_ENABLED VITE_FRIEND_CHALLENGES_ENABLED FRIEND_CHALLENGES_ENABLED
pnpm exec turbo run build --filter=@vietlearning/host-shell... --filter=@vietlearning/gateway...
(cd apps/gateway && node --test --test-concurrency=1 test/friend-challenges.test.mjs test/ban-be-schema-migration.test.mjs)
pnpm --filter @vietlearning/mfe-learner exec vitest run src/friends
export E2E_PORT=4385 E2E_GATEWAY_PORT=4059 VITE_GATEWAY_URL=http://localhost:4059
pnpm --filter @vietlearning/host-shell build
pnpm --filter @vietlearning/host-shell size
pnpm --filter @vietlearning/host-shell exec playwright test --project=pixel-7 friend-challenges.spec.ts
export FRIEND_CHALLENGES_ENABLED=true VITE_CHAT_ENABLED=true VITE_FRIEND_CHALLENGES_ENABLED=true
pnpm --filter @vietlearning/host-shell build
pnpm --filter @vietlearning/host-shell size
pnpm --filter @vietlearning/host-shell exec playwright test --project=pixel-7 friend-challenges.spec.ts
```

Từ nền `1112319`, kiểm ba bản build Chromium: cả hai cờ giao diện tắt, chỉ bật chat, bật chat và thử thách. Cả ba đều đạt trần hiện có. Hai bản đầu không chứa mã thẻ thử thách hoặc gọi API thử thách. Muốn chạy đối chứng thứ hai, bật riêng `VITE_CHAT_ENABLED=true`, build lại và chạy lại lệnh đo cùng Playwright trước khi bật cờ còn lại.

Mỗi lượt chỉ chạy ca đúng cấu hình, bỏ qua ca đối chứng còn lại. Khi bật, dùng hai hồ sơ Chromium riêng 390 và 320 px, tài khoản đăng ký và đăng nhập qua Gateway, chấp nhận kết bạn, so từng câu và thứ tự phương án, tải lại lúc chờ rồi kiểm hai góc nhìn khi đủ bài.

Đã chạy riêng nhóm kiểm thử Gateway ở trên cùng `test/friends-concurrency.test.mjs` trên PostgreSQL 16 tạm bằng `TEST_DATABASE_URL` (máy chủ cục bộ dành riêng cho kiểm thử, cho phép tạo và xóa DB thử). Không trỏ biến đó vào DB đang phục vụ. Các kết quả không thay thế kiểm chứng máy Android thật, nhiều Gateway hoặc dịch vụ đã triển khai.

## Hướng mở rộng, chưa triển khai

1. Tách khâu chọn đề và chấm thành hai hàm dùng chung cho cặp và sự kiện. Mỗi trò có loại câu hỏi, phiên bản luật và cách quy đổi riêng. Không lấy điểm do máy người học tự khai. Không so điểm hai trò khác luật.
2. Quản trị chọn loại trò và bộ nội dung đã duyệt, xem trước đề và lịch theo múi giờ, giới hạn nhóm. Người duyệt độc lập chốt bản nội dung, luật xử lý hòa và thời điểm mở/đóng theo UTC. Đổi sau khi chốt phải tạo lượt mới; lưu nhật ký hủy hoặc sửa.
3. Sự kiện có bảng thành viên đăng ký riêng, mỗi người tự đồng ý chia sẻ điểm cho đúng nhóm. Kiểm tư cách khi tham gia, nộp và xem. Mỗi cặp `(eventId, userId)` chỉ có một kết quả; chỉ hiện thứ hạng trong sự kiện sau khi đóng. Không tự thêm toàn bộ nhóm, không tái sử dụng vai trò điều hành chat làm quyền xuất bản. Kiểm thêm các trường hợp rời nhóm, bị chặn, thu hồi chia sẻ và nộp sát giờ đóng.
