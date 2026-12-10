# Kiểm tích hợp Bạn bè · Task 19

**Trạng thái ngày 07/12/2026: đang thực hiện.** Các lượt dưới đây dùng Host Shell bật chat, Chrome, Gateway thật và PGlite trong RAM. Ghi rõ ngoại lệ thiết bị trong từng dòng. [Kế hoạch Task 19](../superpowers/plans/2026-11-25-ban-be.md#task-19-nối-toàn-bộ-pháp-lý-e2e-avd-ngân-sách-rà-tổng-phiên-chính)

| Luồng | Đã kiểm | Còn cần nghiệm thu |
|---|---|---|
| 1–1 | Chrome đã kiểm gửi hai chiều, đóng/mở lại trang khi còn ba tin chữ và một ảnh chờ, đổi tài khoản trong cùng cuộc chat và giữ hàng đợi riêng. Khi khôi phục mạng, tin đến đúng thứ tự, mất phản hồi vẫn chỉ tạo một tin. Kiểm thêm số tin chưa đọc hiện rồi mất sau khi đọc, và bên bị chặn gửi tin bị từ chối. | Đóng và mở app Android thật, đối chiếu chỉ báo chưa đọc trên thiết bị. |
| Ảnh và thu hồi | Chrome chọn PNG, app nén và gửi, máy nhận giải mã được ảnh. Thu hồi và hoàn tác cập nhật ở máy nhận. Hồi quy đóng bitmap tái hiện được trước khi sửa. | Trình chọn ảnh Android thật, tin thoại và tệp chờ khi mất mạng. |
| Cổng tuổi | Khai năm sinh dưới 18 trong Tin nhắn, bị giới hạn ở cả lần mở lại và vẫn vào lộ trình. Tìm bằng tên đăng nhập của tài khoản chưa đủ tuổi qua giao diện gửi lời mời trả thông báo chung “Không tìm thấy người này”. | Tài khoản chưa đủ tuổi trong ca này chưa từng đăng ký handle. |
| Nhóm | Tạo nhóm qua UI, thêm người thứ ba, người mới không thấy tin cũ, chủ rời và chuyển quyền đúng người. | Gọi nhóm và thử hành vi khi một người từ chối trên nhiều thiết bị. |
| Quản trị | Bộ admin 4/4 kiểm owner xem bản chụp, khóa chat, audit và quyền support. Ca khóa chat xác nhận Gateway đóng WebSocket đang hoạt động với mã 4403, từ chối gửi tin và vẫn cho đọc tùy chỉnh học. | Ca này tạo báo cáo qua API thử. UI người dùng gửi báo cáo đã được kiểm ở ca Chrome riêng. |
| Lớp cập nhật | 16 ca update trên Pixel 7 và Android 320 px, chạy cùng bản Host thử với năm ca Bạn bè và một ca Nhập môn. Ngắt mạng lúc lớp cập nhật tải không làm trắng màn. Sau nối mạng và tải lại, 426 còn hiệu lực. | Kiểm lại trên bản ứng viên duy nhất và xác nhận giới hạn gói đầu. |
| Gọi, native và mạng | Trên Chrome với micro giả, gọi 1–1 đạt 3/3. Gọi nhóm với hai người vào đồng thời đạt 0/3. Đối chứng cho người thứ ba vào sau đạt 2/3. Trong ca lỗi, một cặp có offer/answer nhưng đầu trả lời nhận 11 ICE candidate mà chưa phát candidate nào. Đối chứng Chrome ngoài app với mỗi cặp chỉ một bên mở offer đạt 3/3. | Chưa nghiệm thu âm thanh nhóm. Cần xác định điều kiện kẹt trước khi sửa quá trình thiết lập đường truyền, thử đóng tab đột ngột, relay, hai Android thật, FCM, Doze, loa, tai nghe và Bluetooth. |
| Điều kiện tổng | Build Host bật chat và kiểm ranh giới module đạt. `size-limit` trên bản tích hợp: gói đầu 67.409/67.500 byte, mở Tin nhắn lần đầu 55.982/56.000 byte, màn gọi 7.102/35.000 byte, đều tính gzip. | Cần chốt cùng bản đem chấm, bằng chứng pháp lý, kiểm APK và lượt rà toàn bộ trước phát hành. |

Các kết quả theo ngày và mã việc nằm trong [nhật ký dự án](../NHAT_KY_CHUYEN_DOI_MOBILE.md). Các thử nghiệm trước đó trên thiết bị thật có trong [nhật ký điện thoại](THU-DIEN-THOAI-THAT.md).

## Hàng đợi qua lần mở lại · đã kiểm Chrome

Host dùng IndexedDB theo `userId`. Màn chat đọc tin đang chờ theo cuộc trò chuyện. Giữ WebSocket, cơ chế tải bù và API Gateway. Đổi phiên hủy tác vụ của hàng đợi cũ. Token gửi luôn gắn với chủ hàng đợi và giữ `clientMsgId` khi thử lại. Nếu ghi thất bại, màn chat cảnh báo tin có thể mất khi đóng app. Bộ kiểm trên Chrome đã chạy qua tin chữ và ảnh. Các ca tách riêng kiểm metadata giọng nói, lỗi quota, đổi phiên trong lúc tải tệp và việc tab cũ bấm gửi lại một tin đã bị bỏ. Còn thử ghi âm qua lần đóng mở, WebView Android thật, và hai tab khi trình duyệt không có Web Locks.

## Đối chiếu kỹ thuật cho nội dung quyền riêng tư

Trang quyền riêng tư hiện mô tả dữ liệu của gia sư AI. Phần Bạn bè cần mô tả riêng việc lưu tin và tệp trên máy chủ. Theo mã Gateway, cổng tuổi lưu cờ đủ tuổi và thời điểm khai. Báo cáo cung cấp bản chụp tối đa 30 tin cho chủ app. Job dọn xóa bản chụp và ghi chú sau 30 ngày tính từ khi báo cáo đã xử lý hoặc bị bác bỏ, đồng thời bỏ ghim tệp khi không còn bằng chứng nào cần giữ. Lý do và kết quả xử lý vẫn được lưu. Các điểm trên mới được đối chiếu từ mã, còn cần cập nhật nội dung công bố và kiểm trên cấu hình phát hành.

## Checklist Android thật cho bản ứng viên

Chuẩn bị hai điện thoại Android, hai tài khoản thử đủ tuổi đã kết bạn và một APK debug từ cùng commit với Gateway thử. Ghi commit, mã phiên bản APK, SHA-256, model máy, Android, kiểu mạng và thời điểm. Với ca FCM/TURN, dùng cấu hình thử đã duyệt. Hai máy cần tới được Gateway thử qua mạng thực tế của ca đó. Một máy thật ghép cùng AVD chỉ là kiểm sơ bộ.

| Ca | Thao tác | Đạt khi | Bằng chứng cần giữ |
|---|---|---|---|
| Mở lại và đổi tài khoản | Trong chat, mất mạng, soạn ba tin và đính kèm ảnh hoặc ghi âm. Đóng rồi mở lại app. Kiểm tài khoản khác, về tài khoản cũ rồi nối mạng. | Chỉ chủ hàng đợi thấy tin chờ. Máy nhận thấy đúng thứ tự, mỗi tin một lần; ảnh mở và âm thanh phát được. | Ghi thứ tự và số tin ở hai máy, trạng thái chờ, phiên bản APK và log HTTP đã lược dữ liệu định danh. |
| Máy thật cùng Wi-Fi | A gọi B thoại rồi đảo chiều. Làm lại với video, đổi loa, có tai nghe và Bluetooth. Sau khi kết thúc, gọi lại từ bên kia. | Cả hai thật sự nghe nhau, video đúng hai chiều, đổi đầu ra nghe được và gọi lại được. | Bảng chiều gọi, nghe/thấy và thiết bị âm thanh. Không ghi nội dung cuộc gọi. |
| Khác mạng và TURN | Một máy Wi-Fi, một máy dữ liệu di động. Gọi thoại/video, kiểm tuyến kết nối và thử gián đoạn mạng. | Có âm thanh/hình đúng chiều. Ca TURN có bằng chứng cặp kết nối được chọn thuộc loại relay; nếu rớt thì gọi lại được. | Loại candidate được chọn, trạng thái trước/sau và lỗi nếu có. Không lưu SDP, IP hay thông tin xác thực. |
| Cuộc gọi nền/khóa màn hình | Đưa app ra nền, khóa máy hoặc để Doze. Thử nhận, từ chối, và bên gọi gác khi bên kia chưa trả lời. Lặp ca app đã đóng. | Thông báo hiện đúng, thao tác của người nhận mở đúng cuộc gọi sau mở khóa, thông báo dọn khi gác. | Kết quả riêng từng trạng thái máy, phiên bản, dấu thời gian logcat/FCM đã lược nội dung nhạy cảm. |
| Gọi nhóm | Ba người tham gia; một người từ chối hoặc thoát, hai người còn lại tiếp tục. Nếu có người đăng nhập hai máy, đối chiếu chuông cả hai nơi. | Âm thanh đủ giữa người tham gia, người thoát biến mất, kết quả nhiều máy của cùng tài khoản được ghi rõ. | Danh sách thiết bị, chiều âm thanh và khung kết thúc/tham gia đã lược thông tin cá nhân. |

**Đang chờ thiết bị.** ADB chưa thấy điện thoại trong lượt kiểm ngày 07/12. Anh Hùng cần bố trí hai máy và nghe xác nhận các chiều. Quyết định thiết kế và học liệu còn mở là bản phác giao diện sáng của hành trình bản đồ → bài → kết quả → lộ trình, bố cục gọi đến/đang gọi và bản duyệt nội dung kèm bốn mẫu giọng Bắc `a`, `cá`, `o`, `bò` của bài `a và o`.

### Kiểm sơ bộ trên máy ảo ngày 07/12

APK debug flavor Play từ `18ff698`, phiên bản 1.0.0, mã build 1000000. SHA-256 `E14B7D5463A0C3F375248630D8EBDB891802CD61AFC154FE79C95DD4A29169AC`. `check-apk.mjs` xác nhận phiên bản và quyền. Máy ảo API 35 dùng hồ sơ Android thử riêng, Gateway PGlite qua ADB reverse.

Trang chủ hiện, tạo khách thành công, có phần tử mã khôi phục và đồng bộ HTTP 200. Đăng nhập tài khoản thử và mở Tin nhắn. DevTools đặt WebView ngoại tuyến, ba tin xuất hiện ở hàng đợi và Gateway chưa nhận. Sau buộc dừng rồi mở lại app, Gateway nhận đúng ba tin theo thứ tự, mỗi tin một lần. Lượt này xác minh WebView và hàng đợi chữ. Ca nghe hai chiều, ảnh/ghi âm, Bluetooth, Doze, FCM và hai máy khác mạng vẫn chờ điện thoại thật.

### Đối chứng STUN khi gọi nhóm

Cùng bản Host `18ff698`, ba hồ sơ Chrome trên một máy và hai người nhận tham gia đồng thời. Gateway thử không dùng STUN đạt 3/3. Dùng cả hai STUN mặc định đạt 2/3, chỉ Cloudflare đạt 2/2, chỉ Google đạt 1/2. Hai ca lỗi mới có cùng dấu hiệu: cả hai đầu đã tạo offer. Đầu trả lời tiếp nhận offer trong lúc có offer cục bộ, trả answer, áp dụng 11 ICE candidate nhưng chưa phát candidate. WebRTC ngoài app vẫn thành công khi hai đầu tạo offer. Số lượt và số mạng hiện có chưa đủ quy nguyên nhân cho STUN hoặc cho hai offer. Anh Hùng chọn thu thêm bằng chứng trước khi điều chỉnh cách tạo offer.

Để lặp đối chứng, build Host với `VITE_CHAT_ENABLED=true` và `VITE_GATEWAY_URL` trỏ đúng cổng Gateway Playwright. Chạy `ban-be-goi.spec.ts --project=pixel-7 --repeat-each=3 --grep "ba bạn"` với `CHAT_ENABLED=true`. Dùng `STUN_URLS=' '` cho lượt chỉ có địa chỉ cục bộ, hoặc bỏ biến này để dùng cấu hình mặc định. `E2E_GROUP_JOIN=sequential` cho Nam tham gia sau khi Lan và Mai đã nhận âm thanh hai chiều. Các lượt cùng mạng chỉ hỗ trợ chẩn đoán. Ca TURN vẫn cần thấy đường relay được chọn.

### Thoát tab giữa cuộc gọi nhóm

Chạy ca nhóm với `E2E_GROUP_EXIT=close-tab` và Gateway thử không dùng STUN. Đợi cả ba người nhận âm thanh, đóng tab của Nam, mở lại và gọi An đang rảnh. Cả ba lượt tái hiện đều nhận HTTP 409 `call_busy`. Lan vẫn thấy Nam ở nhóm. Ở lượt đối chứng, mở lại URL cuộc gọi cũ, tham gia và bấm kết thúc. Hai người kia vẫn ở trong nhóm, ô Nam biến mất và gọi An trả HTTP 200. Đây là ca kiểm đỏ có thể lặp riêng cho lỗi #8.

Mã Gateway hiện cập nhật trạng thái online khi socket đóng. Tham gia cuộc gọi được giữ riêng và có giới hạn dọn cuộc cũ sau sáu giờ. Cần chốt cách nhận biết một người đã rời thật trước khi chọn cách xử lý tự động. Tiêu chí gồm giữ luồng đang gọi khi đổi mạng hoặc chạy nền, và tránh cho một thiết bị ngắt cuộc gọi của thiết bị khác cùng tài khoản.

### Kiểm relay coturn trên Chrome

Dùng bản Host `18ff698` và Gateway Playwright với `TURN_PROVIDER=static`, `TURN_STATIC_URLS=turn:127.0.0.1:<cổng>?transport=tcp`, `TURN_STATIC_USER` và `TURN_STATIC_CREDENTIAL` của tài khoản thử tạo riêng. Chạy `ban-be-goi.spec.ts --project=pixel-7 --repeat-each=3` với `E2E_CALL_ICE_POLICY=relay` và `CHAT_ENABLED=true`. Chế độ này giữ máy chủ TURN nhận từ Gateway, buộc Chrome chạy relay và kiểm `getStats()`. Một chiều chỉ đạt khi có byte âm thanh nhận và cặp đường truyền thực tế được chọn là relay ở hai đầu. Báo cáo chỉ lưu loại đường truyền, mã lỗi và số byte.

Dùng image `coturn/coturn:4.19.2-r0`. Chỉ ánh xạ cổng listener lên `127.0.0.1`. Hai đầu cùng dùng một coturn nên các cổng relay UDP nằm trong mạng Docker. Container và tài khoản thử tồn tại trong thời gian kiểm. Ca máy thật khác mạng vẫn cần kiểm riêng với TURN dự kiến dùng cho bản chấm. [Bản phát hành coturn](https://github.com/coturn/coturn/releases/tag/4.19.2)

Lượt TCP đầu dùng dải relay `49170–49180`, gọi 1–1 đạt 2/3 và nhóm đạt 0/3. Trong các ca nhóm, Chrome đã mở được cặp có âm thanh hai chiều qua relay, nhưng coturn trả mã `508` khi một số đầu khác xin địa chỉ relay. Vì mỗi đầu có thể xin nhiều địa chỉ cho một kết nối, lượt đối chứng dùng dải `49170–49249`, vẫn giới hạn listener ở máy thử.

Đối chứng Chrome ngoài app dùng cùng trang cục bộ, cấu hình Pixel 7 và micro giả. Khi cả hai kết nối tới coturn qua TCP, hai chiều đều nhận 324 byte ở thời điểm lấy mẫu và cả hai cặp được chọn có loại relay ở hai đầu. Với UDP, ca thử lấy địa chỉ relay không có micro thành công. Ca dùng micro tại trang app chưa lấy được địa chỉ relay qua UDP trong bảy giây. Đây là khác biệt của môi trường thử Windows/Docker cần tính đến khi đọc kết quả, chưa xác định nguyên nhân lỗi gọi nhóm ở cấu hình mặc định.

Khi cổng TURN chưa hoạt động, cả ba lượt gọi 1–1 đều rớt ở bước xác nhận âm thanh. Với coturn UDP đang hoạt động, gọi 1–1 và nhóm đều đạt 0/3 qua từng cấu hình địa chỉ relay loopback và Docker bridge. Bản ghi của cấu hình bridge cho thấy Chrome chưa phát địa chỉ kết nối ở các đầu, chưa chọn cặp relay và chưa nhận byte âm thanh trong thời gian chờ.

Với dải TCP rộng, gọi 1–1 đạt 3/3 và nhóm đạt 0/3. Cả ba lượt gọi nhóm chỉ có 4/6 chiều nhận tiếng qua relay. Hai cặp qua Lan nhận tiếng đủ hai chiều. Ở cặp Mai–Nam, đầu trả lời áp dụng ba địa chỉ từ bên kia nhưng chưa phát địa chỉ nào, trong khi đầu gửi offer phát ba địa chỉ và không nhận được địa chỉ nào. Không ghi nhận `508` ở cả ba lượt. Dấu hiệu giống ca STUN đã ghi ở trên. Cần giữ bằng chứng này khi đối chiếu cách tạo offer. Chưa xác định nguyên nhân chính xác.

### Đối chứng chỉ có hai người trong phòng nhóm

Giữ bản `18ff698`, coturn TCP và dải relay `49170–49249`. Dùng `E2E_GROUP_JOIN=sequential` để Mai vào trước, Nam chỉ vào sau khi Lan và Mai đều nhận tiếng qua relay. Lượt đầu đạt 1/3. Hai lượt dừng ở điều kiện Lan–Mai nhận tiếng, trước khi Nam vào. Đã thêm bản ghi `trang-thai-webrtc-truoc-nguoi-thu-ba` để giữ kết quả của cặp đầu khi hết thời gian chờ.

Lượt lặp có bản ghi đạt 2/3. Lượt đỏ tái hiện trước khi Nam vào. Cả hai đầu Lan–Mai đều tạo offer, kết thúc báo hiệu ở `stable`, nhưng một đầu phát ba địa chỉ và nhận 0, đầu kia áp dụng ba địa chỉ và phát 0. Cả hai đầu nhận 0 byte âm thanh và không ghi nhận `508`. Hai lượt xanh ghi đủ 6/6 chiều qua relay sau khi Nam vào. Tổng hai lượt đối chứng là 3/6, với cả ba lần đỏ xảy ra trước lúc Nam vào. Việc vào tuần tự vì vậy chưa giải quyết lỗi. Kết quả chưa chứng minh mỗi cặp chỉ có một bên gửi offer ban đầu sẽ sửa được lỗi.

Đối chiếu ba bản ghi của ca vào đồng thời, cả hai đầu của cặp Mai–Nam đều tạo offer. Bên trả lời chấp nhận đề nghị từ đầu kia và tạo answer. Cả hai đầu về `stable`, nhưng đầu trả lời vẫn kẹt khi thu thập địa chỉ relay. Bốn chiều có tiếng đều có trình tự một offer rồi một answer. Kiểm thử `PerfectPeer` và `MeshTransport` đạt 11/11. `FakePc` kiểm trạng thái báo hiệu và không chạy quá trình thu thập địa chỉ hoặc truyền âm thanh. Ca Chrome vẫn cần cho lỗi này.

### Sửa: mỗi cặp chỉ một bên gửi offer đầu (MeshTransport)

Theo đối chứng Codex trên máy (một bên gửi offer đầu: nhóm đồng thời 3/3, tuần tự 3/3, 1–1 3/3), `MeshTransport` nay để bên impolite (userId nhỏ hơn) gửi offer đầu. Bên polite chỉ gắn track sau khi nhận offer đó (`PerfectPeer.onRemoteOffer`), nên track của họ đi trong answer, không có offer đụng độ. Nếu sau `FIRST_OFFER_WAIT_MS` (5 giây) vẫn chưa có offer, bên polite tự gắn track và gửi offer để cặp không câm. Kiểm: `MeshTransport.test.ts` (2 ca mới, đỏ trên mã cũ) và `ban-be-goi.spec.ts` (vào đồng thời đạt 3/3 trên hạ tầng không TURN; thêm khẳng định không offer đụng độ). Chưa kiểm qua coturn relay ở môi trường này: cần chạy lại `E2E_CALL_ICE_POLICY=relay` trên máy có coturn.
