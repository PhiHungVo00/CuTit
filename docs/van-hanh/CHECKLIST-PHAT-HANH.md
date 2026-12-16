# Checklist phát hành (AI và quyền riêng tư) — BẢN NHÁP

> Soạn 21/11/2026 (dự án 2 Task 8). Việc phát hành công khai đang hoãn; dùng danh sách này khi tới lúc. Không tự triển khai production.

## A. Build release
- [ ] `VITE_GATEWAY_URL` trỏ `https://…` (không `http://`, không `localhost`); Android release chặn HTTP thường.
- [ ] `pnpm build`, `pnpm test`, `pnpm lint:boundaries`, `pnpm size` đạt; `git checkout -- AGENTS.md` nếu turbo tự sửa.
- [ ] Keystore ký release có (hoãn), `versionCode` tăng.

## B. Chặn phát hành nếu cấu hình thực tế không khớp bản dựng

Các bước dưới đây là điều kiện phải kiểm, **không phải** xác nhận máy chủ thật đã cấu hình đúng. Kiểm trong môi trường cô lập, chặn kết nối ra ngoài. Không chép tệp môi trường, giá trị cấu hình, định danh, mã xác thực hoặc dữ liệu người dùng vào nhật ký, ảnh, PR hay CI. Chỉ ghi đạt / chưa đạt / chưa kiểm theo nhóm. Thiếu bằng chứng thì chưa phát hành.

### B1. Tài khoản

- [ ] Gateway chạy `NODE_ENV=production`, đặt rõ `AUTH_REQUIRED=true` và kiểm lại kết quả sau khi nạp cấu hình. Không dùng `false` ngoài thử nghiệm cô lập: cấu hình vẫn có thể được chấp nhận, nên khởi động thành công chưa đủ. Xác nhận đường dẫn cần đăng nhập từ chối yêu cầu không có phiên.
- [ ] **Mã dự phòng** vẫn dùng được khi không có thư. Giữ `MAIL_PROVIDER=none` và không đặt `VITE_MAIL_RESET=1` nếu chưa có dịch vụ gửi thư thật được bảo vệ. Phản hồi 202 khi quên mật khẩu không chứng minh đã gửi thư.
- [ ] Chỉ hiển thị khôi phục **bằng email** khi cấu hình bản dựng `VITE_MAIL_RESET=1` khớp Gateway `MAIL_PROVIDER=gmail-smtp`: SMTP dùng TLS, thông tin xác thực chỉ ở kho bí mật máy chủ, địa chỉ `MAIL_FROM` khớp địa chỉ đã được phép gửi (nếu bỏ trống thì dùng tài khoản SMTP). Ca giả lập không thay thế xác nhận giao thư qua hộp thư kiểm thử được phép.
- [ ] **Google:** giữ ẩn nếu chưa cấu hình. Nếu bật, `VITE_GOOGLE_WEB_CLIENT_ID` của bản dựng phải khớp `GOOGLE_WEB_CLIENT_ID` của Gateway và đúng môi trường. Kiểm đúng nguồn web hoặc ứng dụng đã đăng ký; không lấy việc nút xuất hiện làm bằng chứng đăng nhập thành công.

### B2. Bản mọi lứa tuổi: không mặc định gửi nội dung cho AI bên ngoài

- [ ] Khi chưa duyệt riêng nhà cung cấp, đối tượng sử dụng và luồng dữ liệu: không cấp khóa AI, không cấu hình các chuỗi `LLM_CHAIN`, `VISION_CHAIN`, `STT_CHAIN`; đặt `TTS_PROVIDER=none`, `CONTENT_TTS_PROVIDER=none`, `CONTENT_AI_IMPORT_ENABLED=false`. Để trống chuỗi chưa đủ: khóa dự phòng có thể tự bật phân tích ảnh hoặc các tác vụ khác; TTS kiểu `openai-compatible` có thể kết nối mà không cần khóa.
- [ ] Kiểm **giá trị có hiệu lực**, không chỉ tệp mẫu: trong môi trường cách ly dùng `loadConfig` rồi chỉ khởi tạo `createAiProviders`, `createTtsProvider`, `createContentTtsProvider`. Bốn nguồn văn bản, hình ảnh, nhận giọng và nhập nội dung cùng hai bộ đọc phải đều trả về `null`. Không gọi suy luận, không gửi thử ảnh/âm thanh. Kiểm cả đường dự phòng và chặn lưu lượng đến dịch vụ AI ngoài dự kiến.
- [ ] **Câu trả lời mẫu không phải AI thật.** Không có nhà cung cấp, Gateway vẫn có thể trả nội dung mẫu (`mock: true`); điều này cũng không có nghĩa ứng dụng chạy hoàn toàn ngoại tuyến. Trên bản dựng VI/EN, ghi rõ khi đang mô phỏng hoặc ẩn chức năng chưa hỗ trợ. Kiểm cả lời mời, màn xin quyền, chính sách và thông báo lỗi: không hứa có AI thật, không nêu đang gửi ra ngoài nếu không gửi, không bỏ sót dữ liệu vẫn chuyển tới Gateway.
- [ ] Nếu phạm vi đổi sang AI thật, phải duyệt lại quyền riêng tư, điều kiện độ tuổi, nhà cung cấp và dự phòng theo nguồn chính thức còn hiệu lực **trước** khi bật. Chỉ thử riêng sau khi được phép; không dùng dữ liệu người học để kiểm. Ghi rõ phạm vi đã kiểm và chưa kiểm.

### B3. Chưa cho phép bật AI production — đối chiếu ngày 16/12/2026

**Vấn đề chưa xử lý bằng mã:** lời xin quyền VI/EN ở `VoiceConsent`, `AiConsentDialog`, `CameraScreen` và chính sách `privacyI18n.ts` mô tả việc chuyển nội dung cho các dịch vụ ngoài. Tuy vậy, Gateway có thể chạy không có nhà cung cấp. Nhãn mẫu trên câu trả lời xuất hiện **sau** khi ứng dụng đã gửi nội dung đến Gateway. Đổi mỗi lời nhắc không giải quyết được việc truyền dữ liệu.

Kiểm cô lập với dữ liệu tự tạo, Gateway và PGlite tạm; đưa yêu cầu trực tiếp vào máy chủ, chặn mạng, không gọi nhà cung cấp:

- `/v1/chat/turn`: sự kiện cuối của luồng SSE có `mock: true`; bản JSON thường không có trường này. Hai lượt thử vẫn tăng hai lượt chat và bộ đếm token của Cu Tít.
- `/v1/speech/transcribe` và `/v1/vision/label` nhận nội dung trước khi trả kết quả mẫu. Âm thanh thử tăng một giây; với trần ảnh thử là một, yêu cầu ảnh thứ hai trả 429. Đây là hạn mức nội bộ của ứng dụng, không phải bằng chứng tính phí của bên ngoài. Không suy ra hiện trạng máy chủ thật từ phép thử này.

**Điều kiện gỡ chặn trong thay đổi riêng:**
- [ ] Trước khi xin quyền hoặc gửi, biết trạng thái hỗ trợ thật của từng tác vụ. Nếu tắt, không rõ hoặc kiểm tra lỗi, không tải nội dung lên để lấy kết quả mẫu và không trừ hạn mức. Nếu vẫn cung cấp ví dụ, dùng ví dụ cục bộ có nhãn.
- [ ] Gateway kiểm lại độc lập và chặn đường gửi không được phép, kể cả nguồn dự phòng. Kiểm bằng dữ liệu tổng hợp khi tắt, mất kết nối và thay đổi cấu hình giữa phiên: không có yêu cầu mang nội dung ra ngoài, không tăng bộ đếm khi chỉ xem mẫu.
- [ ] Đồng bộ lời xin quyền, chính sách và nhãn kết quả theo trạng thái có hiệu lực ở cả VI/EN; bảo đảm giao diện không suy ra có AI thật chỉ vì trường đánh dấu vắng mặt. Không giảm phạm vi xin phép. Chỉ xem xét bật sau khi đủ cả mục B1, B2, B3 và C.

## C. Pháp lý (người dùng điền — AI không tự điền)
- [ ] Tên và email người phụ trách ở mục “Liên hệ” của `/quyen-rieng-tu` (`apps/host-shell/src/screens/ho-so/privacyI18n.ts` khóa `contact1`) — hiện còn `[Cần điền]`.
- [ ] Thời gian lưu nhật ký máy chủ (`collect6`), gói + điều khoản Gemini/Groq/OpenRouter (`ai3`).
- [ ] URL công khai của chính sách và URL yêu cầu xóa tài khoản trên Play Console.
- [ ] Tư cách pháp lý bên kiểm soát dữ liệu, nhân sự bảo vệ dữ liệu, ngày bắt đầu chuyển dữ liệu ra nước ngoài (nộp hồ sơ trong 60 ngày) — `docs/phap-ly/DANH-GIA-TAC-DONG.md` mục C.
- [ ] Khai Data safety theo `docs/phap-ly/DATA-SAFETY.md` mục 4.
