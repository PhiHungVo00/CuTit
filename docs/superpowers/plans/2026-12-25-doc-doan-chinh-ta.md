# Kế hoạch: đọc đoạn và chính tả sau 7 chương Nhập môn

> **Đã làm xong và đã gộp vào main** (đọc đoạn, chính tả, tô chữ: PR #419, #448 và các bản sửa sau). Giữ kế hoạch để tra cứu lý do, không phải việc còn chờ.

Trạng thái ngày 25/12: đọc đoạn và chính tả chuyển sang giao CLI, từng việc một; tô chữ làm sau hai phần đó. Ảnh giao diện gửi duyệt trước khi gộp.

## Đang có sẵn
- Dạng bài `story` (truyện ngắn, nghe cả bài hoặc từng câu, câu hỏi hiểu): 3 truyện ở u1–u3, `packages/exercises/src/story/`.
- Dạng bài `assemble` (ghép âm đầu + vần + thanh): u0c–u0g.
- Thứ tự học và "đã học trước": `packages/content/src/course/intro.ts`.

## Việc đề xuất

### 1. Đọc đoạn (mỗi chương vần u0d–u0g một bài cuối)
- 4 đoạn ngắn, 3–5 câu, chỉ dùng chữ và vần đã học đến chương đó. Có test chặn chữ chưa học.
- Dùng lại `story`, không thêm dạng bài, không đổi hợp đồng API.
- Cần thêm: tiếng 3 miền cho từng câu (dựng như 5 gói vừa rồi), duyệt nội dung.
- Mã mới: hầu như không. Việc chính là nội dung và âm thanh.

### 2. Chính tả (nghe rồi viết lại)
- Bản đầu: nghe một tiếng rồi **ghép bằng mảnh có sẵn**, mảnh nhiễu là các cặp dễ lẫn (c/k, g/gh, ng/ngh, ch/tr, s/x). Dùng lại `assemble` và luật chính tả đã có.
- Khác `assemble` hiện nay: không hiện chữ hay tranh trước, chỉ nghe.
- Chưa làm gõ bàn phím (bàn phím tiếng Việt trên máy người học rất khác nhau).
- Đụng: `packages/contracts` (thêm trường cho `assemble`), `packages/exercises`, nội dung. Bản app cũ chưa hiểu trường mới, nên phải đặt `lessonMinBuilds`.
- Chấm bằng so khớp mã, không thêm thuật toán ngoài A1–A8.

### 3. Tập viết và tô chữ
Trước đây chốt không làm (spec 03/12, kế hoạch 23/12). Theo ghi chú điều phối ngày 25/12, chủ dự án đổi ý lúc 17:49: làm luôn.

**Bản đầu:** hiện chữ mẫu mờ, chấm đầu nét và mũi tên thứ tự nét; người học tô bằng ngón tay; bấm xem lại nét được viết. Phạm vi: 29 chữ cái thường và 5 dấu thanh. Chữ ghép và tiếng làm sau.

**Nét mẫu lấy từ đâu**
- Chữ hiển thị: phông Playwrite Việt Nam (Google Fonts, SIL OFL 1.1, theo mẫu chữ viết tiểu học 2002). Được đóng kèm app thương mại; giữ tệp giấy phép. Đã thấy giấy phép của họ phông chính; phải mở tệp OFL đi kèm trước khi đóng gói.
- Đường nét và thứ tự nét: phông chỉ có viền, không có đường giữa nét. Tìm chưa thấy bộ dữ liệu nét cho chữ Latin/tiếng Việt có giấy phép dùng được, nên phải tự vẽ đường SVG (mỗi chữ và dấu một lần) và nhờ người biết dạy viết duyệt.

**Cách chấm**
- Đề xuất cho bản đầu: **không chấm điểm**. Chỉ cần tô xong thì qua, không tính đúng/sai, không vào SM-2.
- Muốn chấm (tô có đi đúng đường, đúng thứ tự) thì là thuật toán mới ngoài A1–A8, **cần chủ dự án duyệt riêng**.

**Điện thoại:** SVG và Pointer Events, `touch-action: none` trong khung viết để không cuộn trang; khung vuông rộng tối thiểu 280px; nét dày theo ngón tay; có nút xóa và nút bỏ qua (người dùng không vẽ được, trợ năng).

**Dung lượng:** ước tính đường nét dưới 30 KB, phông cắt riêng ký tự tiếng Việt dưới 100 KB; chỉ tải khi mở bài viết, không vào gói đầu. Đo lại bằng size-limit.

**Hợp đồng và bản cũ:** thêm dạng bài `trace` vào `packages/contracts`, đặt `lessonMinBuilds` để bản app cũ không nhận bài này.

## Quản trị
Đoạn đọc, bài chính tả và bài tô chữ (chữ nào ở bài nào) phải soạn, sửa, duyệt được ở trang quản trị như truyện hiện nay (`apps/admin/src/content`). Kiểm trình soạn `story` và `assemble` có đủ chưa trước khi làm; thiếu thì làm cùng PR.

## Giao việc (chạy lần lượt vì máy đang tải cao)
| Phần | Giao cho |
|---|---|
| Soạn đoạn đọc + test chữ đã học | OpenCode DeepSeek 1214, effort low |
| `assemble` chế độ chỉ nghe (hợp đồng, logic, test) | agy CLI Sonnet 5.5, effort medium |
| Giao diện chế độ chỉ nghe | agy CLI Gemini Helium, effort high |
| Tô chữ: khung viết và nét mẫu | agy CLI Gemini Helium (giao diện), Sonnet 5.5 (hợp đồng, test) |
| Dựng tiếng 3 miền | Google Colab theo lô (nếu đã chạy thử được), không thì máy cá nhân |

Trước khi giao: kiểm CLI đã ở bản mới nhất, mở issue nhận việc.
