# Chăm chỉ giữa hai bạn học (bản kiểm, mặc định tắt)

Đây là bảng so sánh **theo từng cặp**, tách biệt mục tiêu phút chung và điểm sự kiện. Không phải bảng xếp hạng tổng XP, không phải chuỗi cá nhân trên thiết bị. Không có quyền quản trị sửa điểm. Hai người cùng điểm cùng đứng hạng 1.

## Cách thử

1. Dùng bản kiểm và Gateway cô lập cùng bật các cờ bên dưới. Vào hai hồ sơ trình duyệt khác nhau với hai tài khoản thử đã có tên người dùng, đủ tuổi dùng tính năng xã hội, kết bạn với nhau. Không dùng tài khoản hay dữ liệu thật.
2. Ở từng hồ sơ, vào **Bạn bè → Chăm chỉ → Tham gia cùng bạn bè**. Trước khi cả hai cùng bật, không hiện bảng đôi. Khi có nhiều bạn, chọn từng người ở “So với”.
3. Ở hồ sơ A, làm bài **Xin chào!** từ đầu khi có mạng. Ở B chọn **Cập nhật** để đối chiếu XP. Chuyển sang **Chuỗi đã xác minh** để xem số ngày. Vượt kiểm tra chủ đề u1 cộng 30 XP; không đạt thì 0. Màn hình tự kiểm tra lại sau 15 giây khi đang mở; cập nhật ngay khi trở lại từ nền.
4. Ở A bấm **Ngừng chia sẻ**. Kiểm tra B không còn xem được; bật lại không được thấy số cũ. Thử bỏ bạn, chặn một chiều, mất mạng, từ chối so sánh, tắt một trong các cờ. Không được giữ bảng cũ hay che quyền rút khi chỉ lỗi tải so sánh.

## Đo cái gì

- Tính từ lúc muộn nhất trong ba mốc: kết bạn, A bật và B bật. Hai người cùng đồng ý, đủ điều kiện xã hội tại thời điểm hỏi, còn kết bạn, không chặn nhau. Chỉ trả hai tổng XP và số ngày của cặp, không trả đáp án, lịch sử, hay lý do vì sao người kia không khả dụng.
- Tuần bắt đầu thứ Hai, giờ Việt Nam. Chuỗi tính các ngày liên tiếp có XP dương do Gateway chấm, từ hôm nay hoặc hôm qua nếu hôm nay chưa học, giới hạn 90 ngày; không lấy ngày đóng băng. Không bù từ dữ liệu đồng bộ.
- Với gói đang thử: **1/12 bài thường** (u1l1) và **3/3 kiểm tra vượt** (u1, u2, u3), hỗ trợ cả ba miền. Bài phải hoàn toàn chấm được bằng lựa chọn / thứ tự từ. Ứng dụng gửi dấu SHA-256 của đúng thứ tự câu hỏi, phương ngữ và dữ liệu đáp án của đề đang học. Thiếu dấu, đề cũ, sai thứ tự hoặc khác dữ liệu sẽ không cấp vé. Cần ngữ cảnh Web Crypto an toàn (localhost/HTTPS). Gateway kiểm tra phiên bản, ngày phát hành, dấu kiểm duyệt và mã băm gói; tự tính 10 + làm tròn(10 × tỷ lệ đúng lần đầu) + 5 nếu hoàn hảo. Tối đa hai lần sửa cuối bài, không cộng điểm sửa. Kiểm tra vượt đạt từ 80% được 30 XP, không làm lại từng câu.
- Không nhận tổng XP do máy khách khai, sự kiện đồng bộ, phút, học ngoại tuyến, phiên ôn, lượt đóng vai hay bài lẫn nói/thanh điệu. Học cá nhân không phụ thuộc dịch vụ xếp hạng; đóng màn, đứt mạng, hết hạn hay đổi gói giữa phiên có thể làm kết quả không được ghi nhận trên bảng này. Không gửi bù.
- Không gửi âm thanh, không gọi nhà cung cấp AI. Phần nói phải có bằng chứng chấm đáng tin cậy gắn tài khoản, phiên, câu hỏi và bản phát hành trước khi tính vào tổng. Chỉ dùng điểm thanh điệu cục bộ hoặc kết quả thử thay giọng nói sẽ làm sai bảng. Để mở rộng chuỗi mà không thu âm, có thể định nghĩa riêng ngày luyện câu hỏi khách quan ở mỗi bài; phải đổi thông báo và xin lại đồng ý trước khi đổi phạm vi.
- Máy chủ chấm lựa chọn thật, **không** chứng minh người dùng thao tác thủ công hay ngăn mọi hình thức lặp lại để kiếm điểm. Một lần làm có một vé gắn tài khoản và lần đồng ý, hết hạn sau 30 phút; ghi kết quả lặp chỉ trả điểm cũ. Giới hạn 32 lượt mở còn lưu mỗi ngày và giới hạn tần suất API. Không dùng cho giải thưởng.

## Cờ, dữ liệu và thu hồi

| Tầng | Mở trong bản kiểm | Khi tắt |
|---|---|---|
| Gateway | `CHAT_ENABLED=true` và `DILIGENCE_ENABLED=true` | Không đăng ký start, finish, compare; không cho tham gia mới. Vẫn đọc lựa chọn của chính mình và rút được. |
| App khi build | `VITE_CHAT_ENABLED=true` và `VITE_DILIGENCE_ENABLED=true` | Không mời bật và không mở lượt mới. Người từng bật vẫn thấy đường ngừng chia sẻ qua trạng thái của chính họ. Cờ giao diện không thay thế cổng máy chủ. |

- Đáp án không ghi vào bảng. Lưu mã lượt, lần đồng ý, loại bài, mã bài, phương ngữ, phiên bản, thời điểm, XP. Cửa sổ đọc tối đa 90 ngày; tác vụ dọn định kỳ xóa phiên quá hạn. Ngừng chia sẻ xóa mọi lượt của lần đồng ý này và thay mã phiên bản lựa chọn, không cho lệnh cũ bật lại. Hẹn xóa tài khoản xóa luôn lựa chọn. Chỉ tắt cờ không đồng nghĩa đã xóa dữ liệu.
- **Không gộp hoặc chạy migration của bản thử trên dữ liệu dùng chung.** Nhánh này kiểm độc lập từ 0016 với 0019_verified_diligence tạm thời. Thứ tự phối dự kiến: 0017–0018 (#178) → 0019_push_opt_in (#213) → chỉ khi duyệt Chăm chỉ, tạo lại 0020_verified_diligence trên nền cuối. Nối snapshot với bản liền trước, kiểm SQL, chỉ mục và thời điểm tăng nghiêm ngặt, thử cài mới và nâng cấp PostgreSQL từ các mốc. Nếu thứ tự đổi, chỉ đánh lại số migration chưa từng áp dụng; không ghi đè dữ liệu hay sửa migration đã chạy.
- Bật phối trò chuyện/thử thách/xếp hạng phải có tối ưu khởi động #214 hoặc tương đương; kiểm lại ngân sách trên URL triển khai và phối cờ cuối. Workflow diligence-smoke trên PR chỉ bật chat + Chăm chỉ trong runner cô lập, không xác nhận cấu hình sản xuất.
- **Không bật production** khi chưa chốt phạm vi xếp hạng, duyệt hiển thị và thông tin quyền riêng tư, kiểm thử trọn bộ trên đúng bản gộp (kể cả kích thước cấu hình bật nhiều tính năng, nhánh tối ưu khởi động riêng) và xác nhận cơ chế dọn dữ liệu. Cập nhật mô tả nếu gói học thay đổi. Phải áp dụng schema trước Gateway mới, kể cả khi cờ tắt vì màn Bạn bè đọc trạng thái rút.
- Hoàn tác: tắt `DILIGENCE_ENABLED` trên mọi Gateway trước, xác nhận không còn so sánh / ghi mới, giữ đường rút trên bản hỗ trợ rồi dựng app với `VITE_DILIGENCE_ENABLED=false`. Không bỏ bảng khi còn thiết bị hoặc dịch vụ cần rút quyền.

## Tái hiện tự động

Dùng môi trường dev sạch đã cài phụ thuộc, build thư viện và Gateway theo CI, trình duyệt Chromium Playwright và PostgreSQL dùng một lần hoặc PGlite trong bộ nhớ. Không trỏ đến DB, khóa hay dịch vụ thật.

```sh
# Từ thư mục gốc, shell sạch, không có DATABASE_URL thật
(cd apps/gateway && node --test --test-concurrency=1 test/diligence.test.mjs)
cd apps/host-shell
export E2E_PORT=44261 E2E_GATEWAY_PORT=44260
export VITE_GATEWAY_URL=http://localhost:44260
export CHAT_ENABLED=true DILIGENCE_ENABLED=true VITE_CHAT_ENABLED=true VITE_DILIGENCE_ENABLED=true
pnpm exec vite build
pnpm exec playwright test e2e/diligence.spec.ts --project=pixel-7
# Bản tắt: đổi cả hai cờ DILIGENCE thành false, build và chạy lại.
```

Kiểm trên nhánh: 7 ca Gateway/PGlite; 51 ca PostgreSQL 16 gồm cấp quyền, lệch cờ, khóa, thay đổi quan hệ, gửi trùng, ngày/tuần, đổi tài khoản và migration; 342 ca UI/luồng học. Chromium hai hồ sơ 390/320, Gateway thật và PostgreSQL cô lập: một lượt thử có sửa cuối bài đạt 11 XP, vượt u1 thành 41 XP, vẫn là 1 ngày; so sánh trả 503 không giữ điểm cũ, cho cập nhật lại khi hồi phục, vẫn rút được và hồ sơ kia tự ẩn. Số điểm bài thường thay đổi theo lựa chọn. Có kiểm axe vùng Chăm chỉ, không phải chứng nhận toàn bộ ứng dụng.

## Việc còn lại: chuỗi luyện câu hỏi, không thu âm (đề xuất, chưa triển khai)

Không mở rộng âm thầm cờ trên. Cần quyết định sản phẩm riêng trước khi viết mã hoặc bật bản này.

- Kiểm kê ba chủ đề u1–u3 ở bản kiểm: 12/12 bài thường đều có 7–9 câu thuộc năm dạng khách quan đang chấm được (98/135 câu). Ba bài nhập vai là luồng riêng. Bản hiện hành chỉ cấp vé cho bài toàn câu khách quan và kiểm tra vượt, không phải toàn bộ 12 bài.
- Đề xuất tên **Chuỗi luyện câu hỏi**. Một ngày được ghi nhận khi hoàn thành phần câu hỏi khách quan của một bài và có ít nhất một câu đúng ở lần trả lời đầu tiên do Gateway xác nhận. Không yêu cầu thực hiện thêm bước nào, không chuyển giọng nói, không lấy tiền hay dùng dịch vụ AI. Không có nghĩa là hoàn tất mọi phần của bài, không phải XP hay chuỗi cá nhân toàn ứng dụng.
- Nếu được chọn: thay phiên bản chính sách; chỉ hiển thị sau khi hai bên tự đồng ý mới, không hồi tố, rút được như trên. Xác nhận riêng có tính lượt vượt chủ đề và cách xử lý mất mạng. Thử cả 12 bài × 3 miền, bài thiếu/đổi đề, bỏ dở, chỉ đúng khi sửa, làm nhiều lượt cùng ngày, ngày giao tuần, khóa quyền, chặn và gỡ bạn.
- Xếp hạng **tổng XP toàn ứng dụng** vẫn là việc khác, chưa đạt. Không thay tổng XP bằng điểm thành phần. Muốn tính bài hỗn hợp cần nguồn bằng chứng phù hợp cho từng dạng bài; không gửi thu âm hoặc tính phí dịch vụ khi chưa duyệt.
