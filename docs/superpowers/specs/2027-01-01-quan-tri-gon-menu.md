# Trang quản trị: phân cấp lại menu và dễ dùng hơn

Chủ dự án (01/01/2027): "nhiều phần quá phân tùm lum làm người quản trị bị rối"; "làm mấy tính năng hiện có trong đó dễ dùng hơn nữa"; "phân cấp lồng ghép lại sao cho hợp lí, phân tích kỹ". Codex viết mã. Xong trước 20/01.

## Nguyên tắc chia

1. Cấp 1 là **việc người quản trị muốn làm**, không phải loại dữ liệu.
2. Trong "Bài học", thẻ đi theo đúng thứ tự công việc: Soạn → Duyệt → Phát hành.
3. Việc hằng ngày nằm trước, việc hiếm (nhân viên, nhật ký, việc nền) nằm sâu nhất.
4. Tối đa 2 cấp trên menu (mục → thẻ). Cấp 3 là nút lọc ngay trong trang.
5. Không bỏ tính năng nào. Quyền theo vai trò giữ nguyên; mục không còn thẻ nào thì ẩn.

## Cây mới

| Mục (cấp 1) | Thẻ (cấp 2) | Trong trang (cấp 3) | Màn cũ gộp vào | Vai trò |
|---|---|---|---|---|
| Tổng quan | Việc cần làm | thẻ số bấm được | mới | mọi vai trò, chỉ hiện việc được quyền |
| | Số liệu | Người học · AI · Bạn bè & chat · Hệ thống | Số liệu | chủ app |
| Bài học | Soạn | Lộ trình · Kho học liệu · Tiếng còn thiếu · Nhập & xuất | Chủ đề & bài học, Kho nội dung, Nhập/xuất | chủ app, biên tập, duyệt |
| | Duyệt | Nội dung · Tiếng đọc chờ nghe | Chờ duyệt, Tiếng đọc | soạn/duyệt như hiện nay |
| | Phát hành | Sắp phát hành · Lịch sử | Phát hành nội dung | như hiện nay |
| Cần xử lý | Góp ý | lọc trạng thái, loại | Góp ý bài học | chủ app, hỗ trợ |
| | Báo cáo vi phạm | lọc trạng thái, đối tượng | Báo cáo chat | chủ app |
| Người học | Tài khoản | | Tài khoản | chủ app, hỗ trợ |
| | Thông báo | | Thông báo hàng loạt | chủ app |
| | Sự kiện nhóm | (khi cờ bật) | Sự kiện | như hiện nay |
| Hệ thống | Tính năng & giới hạn | AI · Bạn bè & chat · Gọi · Tài khoản & thư | Bật/tắt (phần công tắc, hạn mức) | chủ app |
| | Bảo trì & cập nhật | Bảo trì · Ép cập nhật · Dịch vụ đã cấu hình | Bật/tắt (phần còn lại) | chủ app |
| | Nhân viên | | Nhân viên | chủ app |
| | Lịch sử | Nhật ký · Việc nền | Nhật ký, Việc nền | chủ app |

Màn hình rộng: menu trái mở các thẻ con của mục đang chọn. Điện thoại: cùng cây trong ngăn kéo. Địa chỉ trang ghi mục và thẻ (`#bai-hoc/duyet`) để tải lại vẫn đúng chỗ.

## Dễ dùng hơn trong từng màn

- Tổng quan: góp ý mở, báo cáo mở, nội dung và tiếng chờ duyệt, đã duyệt chưa phát hành, việc nhập lỗi, sức khỏe máy chủ. Số đếm đỏ trên menu.
- Đầu mỗi màn: một dòng tiêu đề, bỏ khối minh họa cao; hướng dẫn thành nút nhỏ.
- Tính năng & giới hạn: ô tìm; hạn mức đặt cạnh công tắc liên quan; công tắc khóa gom xuống cuối, thu gọn; nút "Lưu N thay đổi" dính đáy.
- Nhật ký: tên đăng nhập người làm, tên đối tượng, lọc theo người (đổi contract và Gateway; Gateway cũ thì ẩn phần mới).
- Công tắc tạm đóng đăng ký tài khoản mật khẩu mới (contract → Gateway → quản trị → test; app báo rõ khi đang đóng).
- Rà từng màn còn lại: nút chính dễ thấy, lọc gọn một hàng, chữ kỹ thuật (Gateway, TOTP, STT/TTS, TURN, build) đổi sang lời thường, màn trống nói bước tiếp theo.

## Xong là khi

Đủ mọi thao tác cũ; vitest và e2e trang quản trị xanh; ảnh trước/sau ở 1366px và 390px; thử vai trò biên tập, duyệt, hỗ trợ; hướng dẫn quản trị (`AdminGuide`) theo menu mới.

Chưa làm đợt này: tạo tiếng hàng loạt, đổi tên/giải tán nhóm bị báo cáo, xu hướng số liệu.

## Chỉnh sau khi đọc mã từng màn (01/01)

### Ba chỗ đổi so với bản đầu

| Chỗ | Trước | Sau | Vì sao |
|---|---|---|---|
| Tiếng còn thiếu | Bài học › Duyệt | Bài học › Soạn | Màn này chỉ liệt kê chữ chưa có tiếng (`AudioPage` › `Coverage`), không có gì để duyệt; đó là việc phải làm khi soạn. |
| Nhập & xuất tệp | nút trong Soạn | lựa chọn cấp 3 thứ tư | Là cả một trang (tải tệp, xem bảng, xuất); làm nút thì thành trang ẩn không có địa chỉ riêng. |
| Mục chỉ còn 1 thẻ | vẫn hiện hàng thẻ | bỏ hàng thẻ, vào thẳng | Người hỗ trợ và biên tập có nhiều mục chỉ một thẻ. |

### Lồng ghép trong "Tính năng & giới hạn"

Hiện là một danh sách phẳng 29 công tắc rồi 23 ô hạn mức. Mới: 4 thẻ lọc; công tắc con thụt vào dưới công tắc cha; ô hạn mức nằm ngay dưới công tắc của nó. Quan hệ cha con lấy từ `runtimeSettings.ts` của Gateway.

| Thẻ | Công tắc cha | Công tắc con | Hạn mức đặt kèm (khóa) |
|---|---|---|---|
| AI | (đầu thẻ) | | `GUEST_QUOTA_FACTOR` |
| | `tutor` | `tutorCards`, `tutorQuiz`, `tutorQuickReplies` | `GLOBAL_MAX_TURNS_PER_DAY`, `GLOBAL_MAX_LLM_TOKENS_PER_DAY`, `MAX_CHAT_TURNS_PER_DAY`, `MAX_LLM_TOKENS_PER_DAY` |
| | `stt` | | `GLOBAL_MAX_STT_SECONDS_PER_DAY`, `MAX_STT_SECONDS_PER_DAY` |
| | `tts` | | `MAX_TTS_CHARS_PER_DAY` |
| | `vision` | `visionCamera`, `visionChatImage` | `GLOBAL_MAX_VISION_PER_DAY` |
| | `aiImport` | | |
| Bạn bè & chat | `chat` | `chatImages`, `chatVoice`, `friendSearch`, `friendSuggestions`, `friendChallenges`, `diligence` | `CHAT_RATE_LIMIT_PER_MINUTE`, `FRIEND_INVITE_RATE_LIMIT_PER_MINUTE`, `GROUP_SOFT_CAP` |
| | `privateEvents` (cần `chat`) | `privateEventSharing` | |
| Gọi | `liveCall` (gọi Cu Tít) | `liveVideo` | `GLOBAL_MAX_LIVE_SECONDS_PER_DAY`, `LIVE_MAX_CALL_SECONDS`, `LIVE_MAX_SECONDS_PER_DAY`, `LIVE_MAX_SESSIONS_PER_DAY` |
| | `friendCalls` (cần `chat`) | `friendVoiceCalls`, `friendVideoCalls` | `CALL_MAX_PARTICIPANTS` |
| Tài khoản, thư & thông báo | tài khoản | `googleSignIn`, đóng đăng ký mật khẩu mới | `AUTH_RATE_LIMIT_PER_MINUTE`, `FEEDBACK_IP_PER_HOUR` |
| | thư | | `MAIL_DAILY_CAP`, `MAIL_USER_DAILY_CAP`, `MAIL_RESET_RESERVE_RATIO` |
| | `push` (cần `chat`) | `messagePush`, `callPush` (cần cả `friendCalls`), `broadcastPush` | `BROADCAST_MAX_PER_DAY` |

Lỗi hiển thị gặp khi đọc mã, sửa cùng đợt: tắt `push` hoặc `tutor` thì công tắc con vẫn hiện "bật" dù không có tác dụng (`SettingsPage.tsx` chỉ báo tạm dừng theo `chat`, `privateEvents`, `liveCall`, `friendCalls`, `vision`). `callPush` cũng không báo khi `friendCalls` tắt.

Một nút "Lưu N thay đổi" dùng chung cho cả 4 thẻ lọc; chuyển thẻ lọc không mất nháp.

### Mỗi vai trò thấy gì

| Mục › thẻ | Chủ app | Biên tập | Duyệt | Hỗ trợ |
|---|---|---|---|---|
| Tổng quan | Việc cần làm, Số liệu | Việc cần làm | Việc cần làm | Việc cần làm |
| Bài học | Soạn, Duyệt, Phát hành | Soạn, Duyệt | Soạn, Duyệt, Phát hành | ẩn |
| Cần xử lý | Góp ý, Báo cáo | ẩn | ẩn | Góp ý |
| Người học | Tài khoản, Thông báo, Sự kiện | Sự kiện (khi cờ bật) | Sự kiện (khi cờ bật) | Tài khoản |
| Hệ thống | đủ 4 thẻ | ẩn | ẩn | ẩn |

### Thứ tự giao việc (các phần cùng đụng `i18n.tsx`, `SettingsPage` và contract)

1. Một lượt nền: khung menu + địa chỉ `#muc/the` + contract cho nhật ký và công tắc đăng ký; mỗi phần một tệp chữ riêng.
2. Sau đó chạy song song: Tổng quan; Tính năng & giới hạn; Nhật ký; chặn đăng ký ở Gateway + app.
3. Cuối: rà chữ, `AdminGuide`, e2e, ảnh.

Bắt buộc giữ: đổi địa chỉ, bấm Back đều hỏi bỏ nháp; địa chỉ tới thẻ không có quyền thì về thẻ hợp lệ; Tổng quan chỉ gọi API vai trò được phép; nút "Chờ duyệt" cũ thành Bài học › Duyệt › Nội dung; công tắc đóng đăng ký chặn ở Gateway, tài khoản cũ và tài khoản khách vẫn dùng được.
