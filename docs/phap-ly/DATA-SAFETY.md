# Khai báo Google Play — mục An toàn dữ liệu (Data safety) — BẢN NHÁP

> **18/12/2026:** chủ dự án không đưa app lên Google Play hay App Store, và đã bỏ giới hạn tuổi trong app (PR #272). Biểu mẫu giữ lại để tham khảo.

> **Cập nhật 21/11/2026 (dự án 2, Cu Tít AI):** nhà cung cấp AI nay là Google (Gemini), **Groq**, **OpenRouter** (chuỗi dự phòng); thêm **ảnh/khung hình gọi video**, **lịch sử chat chỉ trên máy**. Xem mục 4 cuối tệp.

> Dùng khi đưa app lên Google Play (việc phát hành đang hoãn). Đối chiếu mã nguồn ngày 19/11/2026 — **khai lại nếu mã đổi** (thêm SDK, thêm bảng, đổi nhà cung cấp AI).
> Thuật ngữ theo trang trợ giúp Play Console `support.google.com/googleplay/android-developer/answer/10787469` và yêu cầu xóa tài khoản `…/answer/13327111` (đã đọc 19/11/2026) — **đọc lại bản hiện hành khi khai**:
> - **Collected (thu thập)** = dữ liệu được gửi ra khỏi thiết bị (kể cả tới máy chủ của chính mình). Dữ liệu chỉ ở trên máy thì không phải khai.
> - **Shared (chia sẻ)** = chuyển cho bên thứ ba. Ngoại lệ dành cho nhà cung cấp chỉ xử lý thay mặt dự án theo chỉ dẫn. Bản nháp này tính nội dung tới Google Gemini gói miễn phí là dữ liệu chia sẻ vì điều khoản cho phép Google dùng nội dung để cải thiện sản phẩm.
> - **Processed ephemerally (xử lý tạm thời)** = “chỉ lưu trong bộ nhớ và giữ không lâu hơn mức cần để phục vụ yêu cầu”. Trang không nói rõ có tính phần nhà cung cấp dịch vụ hay không ⇒ chỉ đánh “Có” nếu **gói Gemini dùng khi phát hành không lưu/không dùng dữ liệu để huấn luyện** `[CẦN ĐIỀN]`; nếu không chắc, đánh “Không”.
> - **Optional** = người dùng dùng được app mà không cần cung cấp.

## 1. Tổng quan (trang đầu của biểu mẫu)

| Câu hỏi | Trả lời | Căn cứ trong mã |
|---|---|---|
| App có thu thập hoặc chia sẻ loại dữ liệu người dùng bắt buộc khai không? | **Có** | đồng bộ `/v1/sync`, gửi nội dung tới `/v1/chat`, `/v1/vision/label`, `/v1/speech/*` |
| Mọi dữ liệu thu thập có được mã hóa khi truyền không? | **Có** — HTTPS. Android release chặn HTTP thường (`network_security_config` chỉ cho phép ở bản debug) | `apps/host-shell/android/app/src/debug/` |
| Người dùng có cách yêu cầu xóa dữ liệu không? | **Có** — trong app: Tùy chỉnh → Xóa tài khoản (xóa ngay, `DELETE /v1/me`). Play (answer/13327111) yêu cầu app cho tạo tài khoản phải có cả đường xóa trong app **và một link web** (hoạt động được, nêu tên app/nhà phát triển) để yêu cầu xóa tài khoản và dữ liệu: `[CẦN ĐIỀN: URL trang yêu cầu xóa — có thể là trang /quyen-rieng-tu của bản web + email liên hệ]` | `apps/mfe-learner/src/preferences/AccountSection.tsx` |
| Đã cam kết theo chính sách Families? | Không nhắm tới trẻ em (đã gỡ chế độ trẻ em) — nhóm tuổi mục tiêu `[CẦN ĐIỀN: 13+ hoặc 18+]` | |
| Đánh giá bảo mật độc lập (MASA)? | Không | |

## 2. Loại dữ liệu

| Nhóm Play | Loại Play | Thu thập? | Chia sẻ? | Xử lý tạm thời? | Bắt buộc/Tùy chọn | Mục đích (theo danh mục Play) | Ghi chú |
|---|---|---|---|---|---|---|---|
| Personal info | **Name** | Có | Không | Không | Tùy chọn | App functionality | Tên hiển thị tự đặt cho Bạn học (Play coi biệt danh là “Name”); bạn đã kết bạn, người mình gửi lời mời và (khi bật “Gợi ý mình cho người khác”) bạn của bạn bè, người cùng nhóm học thấy, kèm ảnh đại diện và tên bạn chung |
| Personal info | **User IDs** | Có | Không | Không | Bắt buộc | App functionality, Account management | UUID ngẫu nhiên của tài khoản khách; không email/SĐT |
| Personal info | Email, Phone, Address, … | Không | — | — | — | — | |
| Location | Approximate / Precise | Không | — | — | — | — | IP chỉ dùng cho giới hạn tần suất, không suy ra vị trí |
| Audio | **Voice or sound recordings** | Có | Có (gói miễn phí của Google) | Không (gói miễn phí của Google) | Tùy chọn (`voice` v4 hoặc `live` v1) | App functionality | Giọng nói theo lượt gửi qua Gateway tới Google Gemini, với Groq dự phòng. Tin giọng nói tối đa 15 giây. Cuộc gọi trực tiếp gửi giọng nói thẳng tới Google Gemini Live. Google có thể dùng nội dung để cải thiện sản phẩm và nhân viên Google có thể nghe lại. |
| Photos and videos | **Photos** | Có | Có (gói miễn phí của Google) | Không (gói miễn phí của Google) | Tùy chọn (`camera` v2 hoặc `liveVideo` v1 cùng `live` v1) | App functionality | Ảnh JPEG cạnh dài tối đa 768 px trong chat, Camera từ vựng và một hình mỗi lượt khi gọi video cách cũ gửi qua Gateway tới chuỗi AI cấu hình (`VISION_CHAIN`). Gọi video trực tiếp gửi một ảnh JPEG mỗi giây tới Google Gemini Live khi camera bật. Google có thể dùng ảnh để cải thiện sản phẩm và nhân viên Google có thể xem lại. Dữ liệu camera gửi đi là ảnh tĩnh. |
| Messages | Other in-app messages | Không | — | — | — | — | App không có nhắn tin giữa người dùng |
| App activity | **App interactions** | Có | Không | Không | Bắt buộc | App functionality, Analytics (cho chính người học: thống kê tiến độ) | Kết quả bài làm, thời gian học, XP, tiến độ bài, huy hiệu, thẻ ôn |
| App activity | **Other user-generated content** | Có | Có (gói miễn phí của Google) | Không (gói miễn phí của Google) | Tùy chọn | App functionality | Tin nhắn với gia sư kèm tối đa 10 lượt gần nhất và tóm tắt tối đa 600 ký tự. Câu hỏi văn hóa và phụ đề gọi trực tiếp cũng đi qua Gateway, với phụ đề chỉ gửi một lần khi gác máy để tìm từ mới. Gateway chuyển nội dung tới nhà cung cấp LLM theo cấu hình và không lưu bền. Câu gõ thay nói trong lúc gọi trực tiếp gửi thẳng tới Google Gemini Live. Kho lịch sử chat chỉ lưu trên thiết bị. |
| App activity | In-app search history, Installed apps, Other actions | Không | — | — | — | — | Tìm kiếm trong Cẩm nang văn hóa chạy trên máy |
| App info and performance | Crash logs, Diagnostics | `[CẦN ĐIỀN]` | Không | — | — | — | Hiện không có SDK báo lỗi. Nhật ký máy chủ (thời gian, đường dẫn, IP) — Play không có loại “IP”; nếu hosting lưu log lâu dài, cân nhắc khai “Diagnostics” |
| Device or other IDs | **Device or other IDs** | Có | Không | Không | Tùy chọn | App functionality | Mã nhận thông báo Firebase (FCM), chỉ tạo khi người học bấm Bật thông báo trong Tin nhắn; xóa khi tắt, đăng xuất hoặc xóa tài khoản. Không dùng Advertising ID, tắt Firebase Analytics |
| Financial, Health, Contacts, Calendar, Files, Web browsing | | Không | — | — | — | — | |

Không khai “Advertising or marketing”, “Personalization” cho bên thứ ba, “Fraud prevention” (giới hạn tần suất là bảo vệ dịch vụ, nếu muốn chặt chẽ có thể thêm “Fraud prevention, security, and compliance” cho User IDs).

## 3. Mâu thuẫn cần tránh
- Nội dung khai phải **khớp** chính sách quyền riêng tư (`apps/host-shell/src/screens/ho-so/privacyI18n.ts`) và link chính sách trên Play: `[CẦN ĐIỀN: URL công khai của chính sách]`.
- App đã dùng Firebase Cloud Messaging (dòng Device or other IDs). Nếu sau này thêm Crashlytics/Analytics, **phải** khai lại (SDK đó thu thập Device IDs, Crash logs…).
- Nếu bật TTS bằng Gemini (`TTS_PROVIDER=gemini`), văn bản bài học (không phải dữ liệu người dùng) được gửi đi — không phải khai.
- Nếu đổi nhà cung cấp AI (Nguyên tắc 4) thì cập nhật cả chính sách, hồ sơ `DANH-GIA-TAC-DONG.md` mục B (bên nhận mới) và mục này.

## 4. Thay đổi 21/11/2026 — việc cần quyết khi khai thật
- **Nhà cung cấp mới (Groq, OpenRouter):** vẫn là “nhà cung cấp dịch vụ xử lý thay mặt” (không khai *Shared*) **chỉ khi** có điều khoản xử lý dữ liệu ràng buộc họ làm theo chỉ dẫn của dự án. Gói miễn phí của OpenRouter/Groq có thể lưu và dùng dữ liệu cải thiện dịch vụ ⇒ khó coi là “xử lý tạm thời”. **Khuyến nghị: đánh “Không” cho Processed ephemerally** ở âm thanh, ảnh, tin nhắn tới khi có gói trả phí/ZDR `[CẦN ĐIỀN]`.
- OpenRouter chuyển tiếp tới nhà vận hành mô hình khác (bên thứ ba thứ hai) — nếu giữ trong chuỗi khi phát hành, ghi nhận trong hồ sơ `DANH-GIA-TAC-DONG.md` mục B và cân nhắc đặt cờ ZDR/không huấn luyện (xem `THAM-KHAO-MAU.md`).
- Khai “Collected” cho **Photos** có thể tăng vì khung hình gọi video; khai “Optional” (có công tắc camera trong hộp đồng ý).
- Hộp “Quyền khi nói chuyện với Cu Tít” (Task 5) nêu Google Gemini nhận trước và Groq dự phòng khi Google bận. Chính sách quyền riêng tư mô tả thêm vai trò dự phòng của OpenRouter. `consents.aiProvidersVersion` = `AI_PROVIDERS_VERSION` (hiện 3) buộc hỏi lại khi danh sách đổi.

### Thử nghiệm Chăm chỉ #212 (mặc định tắt)

Luyện thanh trong bài học có thể gửi WAV ≤ 3 giây cho Gateway Bé Cu Tít nếu người học đã đồng ý giọng nói và đang dùng vé XP. Chấm bằng DSP trên Gateway; dữ liệu âm thanh chỉ dùng trong RAM trong lượt chấm, không giữ và không chia sẻ với AI. Chỉ dấu đúng/sai của câu được giữ tạm trên vé đến khi nộp hoặc dọn vé; điểm xác minh cuối là dữ liệu hoạt động học. Không thêm bất kỳ dịch vụ nhận dữ liệu nào cho bản ghi luyện thanh. Luồng bài nói đã có không gửi thêm dữ liệu để tính XP.
