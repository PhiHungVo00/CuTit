# a và o • thử riêng một bài, không bật nội dung chưa duyệt

Nền tích hợp: [#167](https://github.com/PhiHungVo00/CuTit/pull/167), commit 1ab99b4. Không phải bản phát hành. Không thay đổi dữ liệu khóa, tệp đóng gói hay cờ `reviewed` trong Git.

## Phạm vi

- Chỉ bài `u0al1` (10 thẻ, trong đó 4 thẻ học trước, 4 câu chọn, 2 câu nói). Đáp án và nhiễu: **a**/o/ă; **cá**/bò/ò/bo; **o**/a/b; **bò**/ò/bo. Thứ tự hiển thị được xáo trộn. Không mở bài sau, kiểm tra vượt của u0a hay hội thoại nháp.
- Hai ảnh giữ nguyên tệp gốc của dự án `tools/media/source/{m1,m2}.webp` (bò, cá). Bốn WAV tổng hợp miền Bắc ngoại tuyến (VieNeu-TTS 3.8.4 v3 Turbo, giọng Trúc Ly): a/cá bản đầu, o/bò bản sửa. Đối chiếu SHA-256 theo `approved.json`, không dùng gói thử có o/bò bản cũ. Không đưa WAV vào Git.
- Khởi tạo PGlite trống từ bản sao chỉ có một bài Nhập môn. Tạo hai tài khoản thử có quyền duyệt; một tài khoản đóng vai soạn và không thể tự duyệt bốn âm cùng mười mục nội dung. Ảnh đi theo cơ chế riêng của dự án. Mô phỏng hai lần phát hành trong RAM. Trước lần thứ hai, đặt lại bản nháp đủ 6 bài, 8 câu vượt trong kho tạm. Kiểm riêng bản nháp và bản duyệt (1 bài, 0 câu vượt) trước và sau lần phát hành này. Đối chiếu mã băm cả gói Nhập môn và gói dùng chung, vì đáp án nhiễu có thể nằm ngoài gói của bài. Chỉ máy chủ học viên lắng nghe tại localhost; luồng quản trị dùng Fastify.inject.
- Chạy trên bản build web, máy chủ thử nghiệm với PGlite trong RAM, không bật hội thoại nháp. Không chứng minh mic, chấm giọng, thiết bị thật, kho lưu trữ đám mây hay bản phát hành thật. Ngoại tuyến được kiểm **sau khi** ứng dụng và đủ sáu tệp đã lưu tại máy, không phải lượt cài đầu khi mất mạng.

## Dữ liệu đối chiếu

- Gói Nhập môn SHA-256: 6bfa2f5ea03410bc0e3dcf528b4c70aa8e95f85939ab80539095bcf4bd557f8b.
- Gói dùng chung SHA-256: f26668510ccddbbcc402358eb069beeb2f328930b9d675ecc63826a31ae7f91e.
- Tên tệp âm thanh là mã SHA-256 của nội dung WAV kèm đuôi .wav. Xin bộ bốn tệp đã duyệt từ người quản lý nội dung. Nếu thiếu hoặc sai mã, bước kiểm phải dừng; không tự tạo âm thay thế. Khi cập nhật khóa học có chủ đích, đối chiếu nội dung thay đổi trước khi chốt lại mã băm.
- CI mặc định kiểm điều kiện chặn đề rỗng và đề chỉ có thẻ học. Việc đối chiếu âm và luồng dưới đây chạy riêng, không tính là đã chạy chỉ vì CI xanh.

## Chạy lại (PowerShell)

Dùng bản sao sạch, Node 24, pnpm theo dự án và Chrome. Giải nén thư mục `approved-audio-only` bên ngoài Git. Chạy từ gốc dự án. Dùng cửa sổ không đặt DATABASE_URL hoặc TEST_DATABASE_URL. Nếu cần dùng Chromium thay vì Chrome mặc định, đặt QA_CHROMIUM_PATH trỏ đến tệp thực thi Chromium cục bộ.

```powershell
$env:E2E_APPROVED_AUDIO_DIR = (Resolve-Path '..\approved-audio-only').Path
$env:VITE_GATEWAY_URL = 'http://localhost:43871'
corepack pnpm install --frozen-lockfile
corepack pnpm exec turbo run build --filter=@vietlearning/host-shell... --filter=@vietlearning/gateway... --env-mode=loose --concurrency=2 --cache=local:rw
corepack pnpm --filter @vietlearning/mfe-path test
node tools/intro-qa/rehearse.mjs --check-only
Push-Location apps/host-shell
try { node scripts/intro-approved.mjs } finally { Pop-Location }
```

Cổng 43871 và 43872 cần còn trống. Nếu chỉ kiểm nội dung qua API không cần cài Chrome, dừng sau lệnh --check-only. Mặc định chạy cả 4 cấu hình. Nếu cần kiểm riêng, đặt `QA_ONLY` thành `pixel-online`, `pixel-offline`, `small-offline` hoặc `desktop-online`. Không dùng tùy chọn đó khi nghiệm thu toàn bộ. Ảnh chụp nằm ở thư mục tạm được in khi chạy.

## Trước khi phát hành thật

1. Giữ bản đầy đủ 6 bài ở nơi soạn. Không chép đè ví dụ 1 bài lên dữ liệu thật hoặc tái tạo snapshot nguồn từ gói kiểm. Thử trên bản sao dữ liệu mới nhất, kiểm mọi mục thay đổi ngoài ý muốn, kể cả gói dùng chung.
2. Xác nhận cách nạp nguyên hai ảnh đã duyệt vào kho nội bộ theo SHA hoặc duyệt riêng bản sau chuyển đổi. Đường tải ảnh thông thường nén lại cả hai ảnh và tạo mã ảnh mới. Trong thử nghiệm này, dùng kho blob tạm và tham chiếu nguyên tệp của dự án.
3. Dùng hai người được cấp quyền soạn/duyệt độc lập. Đối chiếu đủ bốn WAV, năm chữ, bốn âm tiết và một bài trong chương; chỉ phát khi đã xem trước nội dung, không kèm 5 bài còn lại hay kiểm tra vượt.
4. Xác nhận phiên bản ứng dụng đã có chặn đề 0 câu, đánh giá bản cũ đang dùng và thử trên thiết bị thật trước khi cho học viên dùng. Không dùng script QA để thay quy trình quản trị.
