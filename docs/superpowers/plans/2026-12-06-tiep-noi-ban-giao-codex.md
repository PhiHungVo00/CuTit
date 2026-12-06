# Cu Tít — Kế hoạch thực hiện sau bàn giao

**Người dùng đã duyệt toàn bộ kế hoạch ngày 06/12/2026.** Astra 6.2 rà [bản bàn giao, mục 4–8](../../BAN-GIAO-CODEX.md) và các kế hoạch nguồn. Mốc đối chiếu là `b82adb7`, trùng đầu nhánh `main` từ xa lúc rà. Kết quả thử cũ thuộc về nhật ký được dẫn nguồn. Lượt này chỉ đọc mã, cấu hình và tài liệu.

## Mốc bản đem chấm đã chốt ngày 06/12/2026

Người dùng chọn phương án đầy đủ, gồm **Bạn bè đã nghiệm thu, landing đạt E2E, quản trị đạt E2E, một hành trình học giao diện sáng hoàn chỉnh và một bài Nhập môn có hình chạy trọn vẹn**. Khi xét bản đem chấm, đối chiếu cả năm kết quả trên cùng phiên bản, ghi mã commit, hành trình đã kiểm và mọi ca bị bỏ qua. Dùng chính bài Nhập môn có hình làm bài trong hành trình sáng để có một màn trình diễn liền mạch, với hai kết quả được đánh giá riêng.

Hai tuyến cùng quyết định thời điểm có bản chấm: đợt 0–2 cho E2E và Bạn bè, đợt 3–4 cho bài Nhập môn và giao diện sáng. Khởi động Nhập môn và duyệt phác sáng sớm song song với tuyến Bạn bè. Giữ thứ tự triển khai học liệu đã chốt; nếu cần đưa phần giao diện lên trước quản trị soạn bài để kịp buổi chấm, trình người dùng duyệt việc đổi thứ tự.

## Điều phối theo đợt

### Bảng tiến độ và đối chiếu bàn giao

Cập nhật ngày 06/12 từ tài liệu và cấu hình tại mốc nêu trên. Các trạng thái dưới đây ghi nhận bằng chứng hiện có cho phần việc còn mở. Mục 1–3 của bản bàn giao cung cấp hướng dẫn, lệnh kiểm và quy tắc áp dụng trong mọi đợt.

| Việc trong bàn giao | Đợt / đầu mối dự kiến | Trạng thái hiện có | Bằng chứng còn cần để đóng |
|---|---|---|---|
| Mục 5–6 · Bạn bè Task 19 **(mốc chấm)** | 2 · Sol tích hợp, Astra rà | Đã thử một phần trên điện thoại; còn thiếu bộ nghiệm thu tích hợp | Báo cáo Task 19, ba E2E chat/gọi/nhóm, kết quả thiết bị và lượt rà trên bản ứng viên. |
| Mục 5.2 · Landing **(mốc chấm)** | 0A · Sol | 06/12 · 32/32 E2E đạt cục bộ (DOT0-LANDING). Đã bấm qua bốn màn app và đối chiếu tệp tải thử. | Kết quả GitHub Actions trên bản ứng viên và kiểm APK ký khi phát hành. |
| Mục 5.2 · Quản trị **(mốc chấm)** | 0B · Sol | 06/12 · 4/4 E2E đạt cục bộ với Gateway/PGlite (DOT0-ADMIN). Đã thêm job CI. | Kết quả GitHub Actions trên bản ứng viên. |
| Mục 5 · Một bài Nhập môn có hình **(mốc chấm)** | 3 · Sol | Có spec và kế hoạch; chờ bản chạy được | Vào bài nguyên âm, thấy đúng tranh, nghe mẫu, trả lời, kết thúc bài và kiểm tiến độ sau khi mở lại. |
| Mục 5.2 · Một hành trình học sáng **(mốc chấm)** | 4 · Astra phác, người dùng duyệt, Sol tích hợp | Có mẫu thiết kế; chờ duyệt và kiểm trên app | Từ bản đồ vào chặng, hoàn thành bài, xem kết quả, trở về lộ trình thấy tiến độ mới; toàn luồng dùng giao diện sáng đã duyệt. |
| Mục 4 và 6 · Khách lần đầu trên AVD, hướng dẫn emulator, Quick Start | 0C · Sol | 06/12 · Đạt trên checkout sạch Windows và AVD API 35 riêng (DOT0-KHOI-DONG). | Node 24, pnpm 12.9.1; app web HTTP 200, Gateway healthy; cài APK debug mới, POST guest và sync đều 200, mã khôi phục hiện ở màn Tài khoản. |
| Mục 6 · CLS và tải lười | 0 · Phiên điều phối theo dõi CI | 06/12 · DOT0-CI-NEN: ba lượt main trước thay đổi đều đạt @perf và Lighthouse. Chưa đo lại riêng ca tải lười dưới tải cao. | Ghi lần chạy, route, chỉ số hoặc test lỗi và kết quả chạy lại khi phát sinh. |
| Mục 6 · 12 lỗi/phản hồi điện thoại, hạn chế gọi nhóm, PIN, FCM và APK cũ | 1–2 · Astra điều tra, Sol sửa | Đã có [ghi nhận từng lỗi](../../nhat-ky/THU-DIEN-THOAI-THAT.md); chưa có bằng chứng khép từng mục | Ghi riêng số lỗi #1–12 khi có tiến triển, kết quả trước/sau, phiên bản APK và máy thử; giới hạn còn lại cần ghi rõ. |
| Mục 6 · Phiên đăng nhập, WebSocket và Postgres | 1 · Astra/Sol | Có lần chạy Postgres 16 cục bộ; còn tình huống chưa tái hiện và test đỏ | Kết quả từng tình huống ở bảng kiểm bên dưới, CI có Postgres, cả bộ thoát bình thường. |
| Mục 6, 8 · Hai Android, push, âm thanh và TURN | 2 · Sol + người có thiết bị | Đã thử điện thoại với AVD; còn thiếu hai máy thật, thiết bị âm thanh và relay thực | Ma trận máy/mạng; kết quả từng chiều, Doze, khóa màn hình, Bluetooth và tuyến relay. |
| Mục 6, 8 · Đánh giá A2 | 1 · Sol + người cung cấp mẫu | Chờ bản ghi sáu thanh của người bản ngữ | So sánh đường cao độ và điểm từng mẫu, ghi kết luận và giới hạn. |
| Mục 5 · Nhập môn | 3 · Sol | Đã duyệt spec; theo bàn giao chưa viết mã | Ghi kết quả từng task theo kế hoạch nguồn, gồm một bài trọn vẹn, tiến độ người học cũ và kiểm cuối. |
| Mục 5 · Quản trị soạn bài | 3 · Sol | Đã duyệt spec; chờ đầu vào từ Nhập môn | Chuỗi soạn → duyệt → phát hành → đồng bộ → quay lại, cùng kết quả kiểm cuối. |
| Mục 5, 5.2 · Game hóa/Bạn bè, bố cục máy tính, hồ sơ/nhân vật và giao diện sáng | 4 · Astra thiết kế, Sol thực thi | Có bộ thiết kế tham khảo; còn chờ duyệt các luồng | Theo dõi riêng từng bản phác → spec → mã → kiểm trên app. Thiết kế tối trở lại sau cùng nếu người dùng muốn tiếp tục. |
| Mục 5–6, 8 · Azure, Neon, Pages, APK ký | 5 · Sol + người quản lý dịch vụ | Có kế hoạch; chưa xác minh Neon hoặc triển khai bản thật | Tách kết quả môi trường thử, migration, smoke, ký APK và phê duyệt production. Người dùng giữ keystore. |
| Mục 6, 8 · Quyền riêng tư, sự cố, sao lưu, Data Safety và thu hồi khóa | 2/5 · Người dùng cung cấp, Sol đối chiếu | Tài liệu còn chỗ trống; trạng thái thay/thu hồi khóa chưa được xác nhận | Kiểm khóa chữ `contact1` và ba tài liệu vận hành/pháp lý nêu ở mục 6; ghi xác nhận thu hồi theo dịch vụ, không ghi giá trị khóa. |
| Mục 5–6 · iOS/Safari | 6 · Sol | Có kế hoạch miễn phí, chờ dự án Bạn bè | Kết quả WebKit, Simulator và Safari thật khi có máy; ghi riêng những ca còn thiếu. |
| Mục 4, 6–7 · Sắp xếp repo, worktree cũ và PR #34–38 | Lưu hồ sơ · phiên điều phối | Các đợt đã gộp hoặc đã quyết định bỏ được liệt kê ở mục 4. PR #34–38 đóng; nhánh eval cần giữ | Giữ nguyên quyết định và tài sản. Chỉ mở việc mới nếu có yêu cầu khôi phục hoặc dọn cụ thể. |

**Cách ghi sau mỗi lần làm việc.** Người thực hiện thêm một dòng vào đầu mục 0 của [nhật ký dự án](../../NHAT_KY_CHUYEN_DOI_MOBILE.md), dùng bốn cột sẵn có: mã việc (kèm đợt/task hoặc số lỗi), ngày/nhánh, thay đổi và tệp liên quan, kiểm chứng. Cột kiểm chứng ghi lệnh hoặc thao tác thật, kết quả, phần còn thiếu và bước tiếp theo nếu bị chặn. Gắn PR, commit, CI hoặc báo cáo thiết bị khi đã có.

**Khi tiến độ thay đổi**, người phụ trách cập nhật dòng tương ứng trong bảng trên, ghi ngày và mã dòng nhật ký mới nhất. Phiên điều phối đối chiếu bằng chứng khi kết đợt. Phân biệt đã sửa mã, đã kiểm trên máy, đã gộp, đã triển khai và đã nghiệm thu. Năm dòng mang nhãn “mốc chấm” chỉ được ghi đạt khi có kết quả tương ứng trên cùng phiên bản ứng viên.

### Thứ tự và điều kiện chuyển đợt

Các đợt bên dưới có thể gối nhau theo cột “Chờ gì”. Ưu tiên đề xuất là lấy bằng chứng sớm cho đường phát hành Android và cho Sol mở các đầu việc cục bộ độc lập. Người dùng đã chốt thứ tự học liệu **Nhập môn → quản trị soạn bài → bài học kiểu game → bố cục máy tính → hồ sơ/nhân vật**. Bố cục máy tính và dự án Bạn bè là hai kế hoạch riêng dù cùng mang số 4.

| Đợt và mục tiêu | Chờ gì | Sol làm gì, phần nào chạy song song | Bằng chứng để kết thúc |
|---|---|---|---|
| **0 · Có bộ kiểm chạy lại được** | Có thể mở ngay trên máy phát triển. | Tách ba gói: (A) landing, đi từ CTA sang đúng màn app và tải tệp APK mẫu, so SHA-256; (B) chạy hai E2E admin hiện có, bổ sung báo cáo chat và phân quyền; (C) Quick Start trên môi trường sạch, thử tạo khách lần đầu trên AVD, cập nhật bước đăng ký trong skill. A và B dùng cổng riêng; một Sol tích hợp CI, giữ trace theo ứng dụng. | Lưu kết quả từng suite, lỗi tái hiện và ca bỏ qua. CI thực sự gọi suite admin và landing. Theo dõi CLS ở trang chủ và test tải lười ở learner/social qua các lần chạy, chỉ điều tra lại khi có bằng chứng tái diễn. |
| **1 · Ổn định đăng nhập và các luồng trên điện thoại** | Có thể điều tra cùng đợt 0. Astra nhận lỗi khó, Sol nhận phạm vi sửa khi có nguyên nhân hoặc hành vi đích rõ. | Một Sol phụ trách test Postgres, một Sol phụ trách Bạn bè/Android, một Sol phụ trách hội thoại với Cu Tít hoặc Vision nếu còn người. Chia theo bảng lỗi bên dưới. Đồng thời Astra có thể lập bản phác sáng cho màn gọi đến/đang gọi. | Có test hồi quy cho lỗi đã xác nhận, bằng chứng trước/sau trên thiết bị cho lỗi native. Ghi rõ trường hợp còn phụ thuộc thiết bị, dữ liệu hoặc quyết định UX. |
| **2 · Nghiệm thu Bạn bè, Task 19** | Kiểm trên cùng phiên bản đã tích hợp Task 15–18. Có thể viết kịch bản từ đợt 0; nghiệm thu mỗi luồng sau khi xử lý lỗi chặn của chính luồng đó. | Sol viết ba E2E chat/gọi/nhóm: DM, tệp, offline rồi gửi lại đúng thứ tự; tuổi, chặn, báo cáo và khóa chat; quyền nhóm; kết nối thoại và byte nhận được, gọi nhóm, rời cuộc gọi và relay coturn. Dùng chung dữ liệu báo cáo với admin khi thích hợp. Sol khác đối chiếu chính sách và chạy AVD/thiết bị. | Theo [Task 19](2026-11-25-ban-be.md), ghi `docs/nhat-ky/DA4-KIEM-TICH-HOP.md`, build/test/boundaries/size/E2E/axe, kiểm bundle và rà kiến trúc. Ghi kết quả theo thiết bị và dịch vụ. Việc bật chat production cần đủ điều kiện Task 17 + 19. |
| **3 · Nhập môn rồi quản trị soạn bài** | Nhập môn có spec duyệt, có thể bắt đầu cùng 0–2 nếu đủ người. Điều kiện kỹ thuật để khởi động dự án 5 là Task 1–4 dự án 3 trên main, gồm `contracts/course`, `intro.ts` và `/media`. Giữ trình tự sản phẩm đã chốt khi xếp lịch. | [Nhập môn](2026-12-03-hoc-tu-dau-co-hinh.md): schema → dữ liệu/dạng bài → một bài nguyên âm có tranh/giọng Bắc → các unit còn lại. [Soạn bài](2026-12-03-quan-tri-soan-bai.md): phát hành và đồng bộ → sửa/duyệt → tệp → nhập/xuất → trạm âm thanh → nhập bằng AI. Sau khi chốt contract, tách việc ở Gateway và app theo đầu vào/đầu ra đã thống nhất. | Người học mới hoàn thành một bài và người học cũ tiếp tục đúng chỗ. Quản trị sửa, duyệt, phát hành và quay lại bản cũ được. App nhận học liệu mới ở bài kế tiếp, dùng được bản lưu khi offline. Mỗi dự án còn có bước kiểm cuối theo kế hoạch riêng. |
| **4 · Giao diện sáng và game hóa** | Khảo sát bộ thiết kế và phác màn gọi được làm sớm. Viết spec sau khi duyệt phác, triển khai theo thứ tự dự án 2 → bố cục máy tính → hồ sơ. | Đối chiếu 31 route sáng, 12 mẫu tương tác và 19 khung minh họa với route thật. Phác luồng bản đồ → bài học → kết quả, khung cho 14 dạng bài, màn máy tính và hồ sơ. Khi bàn game hóa, Astra trình luồng học một mình và một phương án nối Bạn bè, ví dụ mời bạn cùng luyện sau chặng. Sol chỉ thực thi phương án đã duyệt. | Có danh sách trạng thái còn thiếu, bản phác sáng được duyệt trên điện thoại/máy tính, tiêu chí về tiến độ, quyền tham gia và cách học tiếp khi bạn từ chối. [Đề bài giao diện](../../thiet-ke/GIAO-VIEC-CODEX-THIET-KE-GIAO-DIEN.md). |
| **5 · Hạ tầng thử rồi phát hành đồ án** | Chuẩn bị script, cấu hình mẫu, gói release và tài nguyên thử có thể đi cùng 0–2. Phần tối ưu quét cuộc gọi trong Azure Task 1 chờ thống nhất với người sửa lỗi #8. Production chờ **Bạn bè Task 15–19 đã gộp**, bản chọn phát hành đạt kiểm, người dùng cho phép. | Sol chuẩn bị cục bộ; khi có môi trường, dùng hostname thử và nhánh Neon riêng để kiểm migration, IP, SSE, WebSocket, OTP, lưu tệp sau restart và mức sử dụng Neon sau 48 giờ. Bản thật: sao lưu → migration Neon → Gateway Azure → Pages và APK ký cùng trỏ đúng Gateway → thử lại web và Android. | Tag, smoke test, thử khôi phục/đường lui, chủ sở hữu vận hành và các chỗ trống về liên hệ/sao lưu đã rõ. Mốc mong muốn 09/12, chấm khoảng 31/12 theo spec, không lấy ngày thay cho kết quả kiểm. [Azure](2026-12-04-gateway-azure.md) · [Pages, APK và vận hành](2026-12-02-trien-khai-do-an.md). |
| **6 · iOS miễn phí và giao diện tối** | [iOS Task 1–5](2026-12-02-mo-rong-ios.md) đã chốt chờ dự án Bạn bè xong; có thể tiến hành độc lập với phần quản trị học liệu. Giao diện tối đặt cuối theo yêu cầu hiện tại. | Sol kiểm PWA, WebKit và bản build Simulator theo điều kiện máy chạy. Tách kết quả Safari/iPhone thật khi có thiết bị. Sau các đợt giao diện sáng, Astra trình lại phương án tối để người dùng quyết định có triển khai hay không. | Bằng chứng ghi rõ trình duyệt, Simulator hoặc máy thật. TestFlight/push native trả phí thuộc phần mở rộng, cần duyệt riêng. |

## Danh sách kiểm cho đợt 1–2

Số lỗi khớp [nhật ký điện thoại](../../nhat-ky/THU-DIEN-THOAI-THAT.md). Mỗi dòng giao một đầu mối chịu trách nhiệm. Lỗi hội thoại với Cu Tít và độ chính xác Vision được theo dõi riêng với nghiệm thu Bạn bè.

| Phạm vi | Việc cần khép và cách kiểm |
|---|---|
| Auth, DB, WebSocket | Cô lập dữ liệu của các suite từng đỏ 24 ca trên Postgres; chạy lại toàn bộ và kiểm tiến trình thoát. Đưa suite cạnh tranh lên CI có Postgres. Kiểm ba route đổi/đặt lại mật khẩu, trường hợp đăng nhập đúng lúc đổi mật khẩu, refresh đồng thời, WebSocket còn mở sau thu hồi và trạng thái thiết bị thứ hai khi access token hết hạn. Astra thống nhất hành vi phiên trước khi Sol đổi auth. |
| Kết bạn và chat | **#5, #6, #9**: từ bạn mới → DM/gọi, hướng dẫn đặt tên khi thiếu tên hiển thị, gửi được ảnh từ trình chọn của Android đến máy nhận. Với #9, xác định điểm ngắt từ chọn ảnh đến request upload. |
| Gọi bạn bè | **#8** tái hiện cuộc gọi kẹt 409 và thử gọi lại sau khi kết thúc/rớt mạng. **#7, #10, #11** kiểm chuông, nhạc nền sau cuộc gọi và hai màn gọi đã duyệt. Kiểm từ chối theo người trên nhiều thiết bị, thành viên còn lại, khóa PIN, FCM hủy đến trước lời mời, APK cũ với Gateway mới. Ghi giới hạn hoặc cách nâng cấp đã thử. |
| Hội thoại và camera | **#1, #2, #3** kiểm khi nào dừng thu, request STT, cấu hình TTS và kết quả thoại/video. **#4** kiểm camera trước/sau riêng trong gọi Cu Tít, gọi bạn và Vision. **#12** đối chiếu các ảnh có đáp án biết trước, ghi trường hợp nhận thừa. Với A2, chờ bản ghi sáu thanh của người bản ngữ để so đường cao độ và điểm. |
| Thiết bị, mạng | Sau khi hai bên kết nối lại ổn định: hai Android thật nghe **cả hai chiều**, thấy video, thử loa/tai nghe/Bluetooth, ra nền, Doze, push khi app đóng, mở từ thông báo, khóa màn hình. Thử khác mạng và ghi được đường relay HF TURN. Kết quả coturn cục bộ được ghi riêng. |

## Cách mở việc song song cho Sol

Với Azure, gộp Task 1–3 của kế hoạch hạ tầng trước khi mở Task 4 trên môi trường thử. Người dùng có thể chuẩn bị tài khoản và tên miền trong thời gian này. Với E2E admin, suite quản trị chịu trách nhiệm màn xử lý và quyền theo vai trò; suite Task 19 chịu trách nhiệm việc người báo cáo gửi được bằng chứng và tài khoản bị khóa mất quyền chat.

- **Lượt đầu, nếu có hai Sol:** một Sol mở landing E2E, một Sol mở admin E2E. Astra rà lỗi #8 và luồng auth, Luna tập hợp dữ liệu thử, phiên bản app và kết quả cũ. Khi một Sol rảnh, ưu tiên sửa lỗi đã rõ đang chặn Task 19. Nếu chỉ có một Sol, làm admin E2E trước vì suite hiện chưa vào CI.
- **Mỗi thay đổi dùng chung có một đầu mối:** tích hợp một lần vào workflow CI; giữ bộ dữ liệu/cổng riêng cho từng suite. Auth và Task 19 cùng đụng WebSocket thì thống nhất hợp đồng thu hồi trước. Sửa vòng đời cuộc gọi và tối ưu quét Azure nối tiếp. Duyệt bố cục cuộc gọi trước khi Sol sửa cùng màn cho chuông, camera hoặc nhạc. Phần logic độc lập có thể kiểm trước.
- **Sau khi có contract học liệu:** chia Gateway/app theo module. Tách nhánh và người sở hữu cho `contracts/course`, migration và đăng ký route chung. Đưa E2E quản trị soạn bài vào đợt dự án 5 sau khi tính năng tương ứng tồn tại; E2E quản trị góp ý/báo cáo hiện hành chạy sớm.
- **Mục lưu trữ:** đợt tách schema cũ đã bỏ; PR #34–38 đã đóng và chưa gộp, không tính vào khối lượng đã hoàn thành. Giữ nhánh cục bộ duy nhất có `eval:llm`; việc dọn hoặc khôi phục worktree cũ chỉ mở khi người dùng có nhu cầu và đã kiểm bản sao.

## Các mốc cần người dùng

| Khi nào | Quyết định hoặc đầu vào |
|---|---|
| Trước khi dùng dịch vụ thật | Người dùng tự xác nhận đã thay và thu hồi các khóa nêu ở mục 8 của bàn giao. Chỉ ghi trạng thái. Cung cấp thông tin liên hệ và người phụ trách còn thiếu cho chính sách, sự cố, bản sao lưu và Data Safety. |
| Trước khi sửa trải nghiệm gọi, thiết kế và game hóa | Duyệt bản phác **gọi đến/đang gọi**; chốt thao tác kết thúc lượt nói ở #1 nếu có nhiều cách. Khi đến dự án 2, chọn trải nghiệm khuyến khích hay có áp lực, mức xuất hiện của Cu Tít/nhân vật và điểm nối Bạn bè nào đáng đưa vào bản đầu. Luồng học cá nhân cần hoạt động được khi người học không dùng tính năng xã hội. |
| Khi cần bằng chứng thực tế | Bố trí hai Android thật, âm thanh hai phía, mạng khác nhau và phụ kiện cho ca cần thiết. Cung cấp bản ghi chuẩn sáu thanh. Chọn nhà cung cấp tranh AI nếu mở Task 14 Nhập môn; các bài dùng tranh sẵn vẫn tiến hành được. |
| Tới bước hạ tầng và phát hành | Người dùng quản lý tài khoản/tên miền, ngân sách, quyền thao tác từ xa, keystore và ký APK. Duyệt tag và thời điểm lên production sau báo cáo nghiệm thu. Azure, Neon, Pages, mail OTP và phạm vi iOS miễn phí đã có quyết định; chỉ hỏi lại khi điều kiện thực tế thay đổi. |
