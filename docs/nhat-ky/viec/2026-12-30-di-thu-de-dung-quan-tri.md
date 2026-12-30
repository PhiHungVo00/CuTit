# Đi thử mức dễ dùng của trang quản trị (30/12/2026)

Phiên Claude (luồng "quản trị"). Chỉ đi thử và đề xuất, **không sửa mã**.

## Cách thử

Gateway (PGlite tạm) và `apps/admin` bản build chạy trên localhost, `main` tại 0c2c18e1, tài khoản chủ app tạo tại chỗ.
Không đụng máy chủ thử hay dữ liệu thật. Trình duyệt Chrome 1366×768 và 390×844.

## Đã thấy khi chạy thật

| Mức | Chỗ khó dùng | Đề xuất |
|---|---|---|
| Cao | Đang soạn dở mà bấm mục khác thì mất chữ, không hỏi. Đã thử: từ mới, bài tập vừa thêm, công tắc chưa lưu. Thấy trong mã, chưa thử: hết phiên giữa lúc soạn cũng gỡ trình soạn (`App.tsx` `onExpired`) | Hỏi trước khi rời khi còn thay đổi chưa lưu (cả đóng/tải lại tab) |
| Cao | (Thấy trong mã, chưa thử) Lưu bị lỗi khi sửa mục có sẵn thì hiện nút "Tải bản mới nhất"; bấm vào sẽ thay chữ đang sửa bằng bản máy chủ và báo "Đã lưu bản chỉnh sửa." (`ItemEditor.tsx`, `run`) | Chỉ hiện nút khi lỗi là xung đột, hỏi trước khi bỏ chữ, đổi câu báo |
| Cao | Chủ app tạo mục rồi không tự duyệt được, nhưng nút Duyệt vẫn bấm được; kèm nút "Tải bản mới nhất" không liên quan | Cần chủ dự án chọn: cho chủ app tự duyệt, hoặc giữ hai người và ẩn nút, ghi rõ "chờ người khác duyệt" |
| Cao | Danh sách bài tập trong bài học chỉ hiện mã (w1, cs1) | Hiện chữ tiếng Việt, mã để nhỏ |
| Vừa | Kho nội dung: câu hiện bằng bản tiếng Anh, tình huống chỉ hiện hs1… | Tiêu đề là tiếng Việt, bản dịch ở dòng phụ |
| Vừa | Tạo lại từ đã có (dứa) không cảnh báo | Báo "đã có w32" và cho mở mục đó |
| Vừa | Tải lại trang là về "Góp ý bài học", không giữ màn đang làm | Ghi màn đang mở vào địa chỉ |
| Vừa | Đưa một từ mới tới người học: tạo, gửi duyệt, duyệt, gắn vào bài, lưu, gửi duyệt, duyệt, phát hành; qua 3 mục menu và 2 tài khoản (suy từ mã và e2e, chưa chạy hết chuỗi) | Nút "Thêm vào bài học" ở mục vừa duyệt, thanh các bước còn lại |
| Vừa | Điện thoại: menu 15 nút chiếm hơn nửa màn đầu | Gấp menu vào một nút |
| Thấp | Gửi duyệt xong lại báo "Đã lưu bản chỉnh sửa." | Báo "Đã gửi duyệt" |
| Thấp | Chữ kỹ thuật: Gateway, TOTP, STT/TTS, TURN, token, build, "Việc nền" | Đổi sang lời thường |
| Thấp | "Bật/tắt và giới hạn" và "Số liệu" rất dài (khoảng 5.000 px) | Chia thẻ, công tắc bị khóa gom xuống cuối (nhiều công tắc khóa vì máy thử chưa cấu hình dịch vụ) |

## Chưa thử

Vai trò biên tập/hỗ trợ, báo cáo chat, nhập tệp, tải/duyệt âm thanh, sự kiện nhóm (cờ tắt), phiên hết hạn, hai người sửa cùng lúc, độ chậm trên máy chủ thật.
Mất mạng lúc bấm **Tạo** mục mới: chữ vẫn còn (ổn).
Khóa tài khoản, gỡ ảnh/tên, gửi thông báo có bước xác nhận (đọc mã).
`ItemFields.tsx` cắt ngầm quá 4000 ký tự đã có luồng khác giữ, không xét.

## Đã sửa (30/12, chủ dự án duyệt sửa hết 6 mục và cho chủ app tự duyệt)

Phần "Cách thử" ở trên là đợt đi thử ban đầu. Đợt sửa này (#602, PR #600):

- **Gateway:** chủ app (owner) tự duyệt được nội dung và tiếng đọc của mình, có nhật ký (`workflow.ts`, `content.ts`, `audio.ts`, `contentAudio.ts`, `audioOverview.ts`); nhãn câu và tình huống là tiếng Việt (`labelOf`).
- **Trang quản trị** (agy viết, chế độ chỉ sửa tệp theo lời chủ dự án): hỏi trước khi bỏ chữ đang soạn, hết phiên thì đăng nhập lại đè lên trên; "Tải bản mới nhất" chỉ hiện khi xung đột; câu báo đúng việc; bài học hiện chữ tiếng Việt; cảnh báo từ trùng; menu gấp ở màn ≤ 760px (hướng dẫn tự mở menu).

**Rà thêm cùng ngày:** nhãn bài tập lấy từ danh sách theo loại (mở u1: 8 lượt gọi, không gọi chi tiết từng mục); đăng nhập lại dùng `<dialog>` modal, lỗi phiên không gỡ trình soạn; cảnh báo trùng đọc hết các trang; Thông báo hàng loạt cũng hỏi trước khi bỏ nháp.

**Đã kiểm trên máy:** vitest trang quản trị 202/202; e2e trang quản trị 29 qua, 1 bỏ qua (sự kiện nhóm, cờ tắt); test Gateway nội dung, tiếng đọc, nhãn; trên trình duyệt với máy chủ cục bộ đã thử xung đột hai tab (Ở lại giữ chữ, Bỏ thay đổi lấy bản mới) và hết phiên giữa lúc soạn (đăng nhập lại, chữ còn, lưu được). Bài e2e nhập bảng tính từng đỏ một lần trên CI và một lần trên máy ở bản trước khi rà thêm.

**Chưa kiểm:** vai trò biên tập/hỗ trợ bằng tay, điện thoại thật. 

**Rà bảo mật (`kien-truc`, cùng ngày):** không có đường nào cho vai trò khác tự duyệt. Đã vá hai lỗi ở bước đăng nhập lại: tài khoản khác không còn thấy bản nháp của người trước (khóa theo tài khoản), và trang phía sau bị ẩn, không thao tác được trong lúc chờ đăng nhập (kể cả khi bấm Esc nhiều lần).

**Chưa làm (ngoài 6 mục):** tải lại trang vẫn về màn đầu; chữ kỹ thuật; hai màn Số liệu và Bật/tắt còn rất dài; chuỗi bước đưa từ mới tới người học còn dài.
