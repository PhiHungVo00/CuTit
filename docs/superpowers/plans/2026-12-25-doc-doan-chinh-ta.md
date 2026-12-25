# Kế hoạch: đọc đoạn và chính tả sau 7 chương Nhập môn

Trạng thái: **CHỜ XÁC NHẬN** (AGENTS.md mục 6). Chưa viết mã, chưa giao CLI.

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

### 3. Tập viết / tô chữ: chưa đưa vào
Trước đây đã chốt **không làm** (`docs/superpowers/specs/2026-12-03-hoc-tu-dau-co-hinh-design.md`, mục ngoài phạm vi, và kế hoạch 23/12). Chỉ làm nếu chủ dự án đổi ý. Khi đó bản đơn giản nhất là tô theo nét mẫu, **không chấm nét** (chấm nét là thuật toán mới, ngoài danh mục A1–A8).

## Quản trị
Đoạn đọc và bài chính tả phải soạn, sửa, duyệt được ở trang quản trị như truyện hiện nay (`apps/admin/src/content`). Kiểm trình soạn `story` và `assemble` có đủ chưa trước khi làm; thiếu thì làm cùng PR.

## Giao việc (sau khi duyệt, chạy lần lượt vì máy đang tải cao)
| Phần | Giao cho |
|---|---|
| Soạn đoạn đọc + test chữ đã học | OpenCode DeepSeek 1214, effort low |
| `assemble` chế độ chỉ nghe (hợp đồng, logic, test) | agy CLI Sonnet 5.5, effort medium |
| Giao diện chế độ chỉ nghe | agy CLI Gemini Helium, effort high |
| Dựng tiếng 3 miền | Google Colab theo lô (nếu đã chạy thử được), không thì máy cá nhân |

Trước khi giao: kiểm CLI đã ở bản mới nhất, mở issue nhận việc.
