# Rà luồng kiểm TTS ba miền

- Phiên Codex trên nhánh `fix/tts-may-nghe-mien`.
- Đã đọc luồng kiểm trong `apps/gateway/src/services/tts/prebuild.ts`, script dựng tiếng và đường gọi STT Gemini. Gemini hiện nhận WAV và lời nhắc chép lời chung.
- Đã chạy `node tools/ai-dang-giu/main.mjs prebuild-tts prebuild.ts eval-tts-check`. Sandbox chặn cấu hình GitHub CLI và kết nối Git tới GitHub. Kiểm tra bổ sung qua GitHub và worktree thấy PR #401 đang sửa `apps/gateway/package.json`, tệp cần thêm lệnh đo. Chờ chủ dự án quyết định phạm vi.
- Build nền `node node_modules/typescript/bin/tsc -p apps/gateway` thành công. Sau build, `node --test test/tts.test.mjs test/tts-colab.test.mjs` trong `apps/gateway` đạt 30/30. Lần chạy trước build gặp lỗi vì `dist` cũ.

## Thực hiện

- Người điều phối xác nhận làm trên nhánh hiện tại, chạy script đo trực tiếp và để PR #401 xử lý `apps/gateway/package.json`.
- `apps/gateway/src/services/tts/prebuild.ts` áp dụng tám cặp địa phương một chiều, giới hạn ngoại lệ tên riêng theo cụm và vị trí, xét lại WAV bị loại trước khi gọi TTS, ghi `checkedBy`, `rule` và `heard2`. Lượt nghe Gemini dùng cùng audio, với bộ chờ và ngắt hạn mức dùng chung giữa các gói và miền.
- `apps/gateway/scripts/prebuild-tts.ts` và `apps/gateway/scripts/tts-stt2.ts` nối tùy chọn `--stt2 gemini`, mặc định chờ 4 giây giữa các lần gọi. Script dựng in số câu đạt theo nguồn nghe và luật kiểm.
- `apps/gateway/scripts/eval-tts-check.ts` chọn câu có WAV đã duyệt từ gói `chung`, chia theo ba miền. Mỗi WAV dùng chung cho mẫu dương, mẫu âm khác câu và mẫu âm gần giống. Script trả mã lỗi khi có mẫu khác câu lọt qua luật mới và in số ca gần giống lọt qua.
- `apps/gateway/test/tts.test.mjs` kiểm cặp từ, tên riêng, điều kiện gọi lần hai, 429 và nội dung lời nhắc Gemini bằng STT giả.

## Kiểm tra

- Trước khi sửa, `node --test --test-name-pattern='tám cặp|đúng vị trí|Gemini chỉ|Gemini 429|WAV câu bị loại' test/tts.test.mjs` thất bại cả 5 ca mới. Chạy lại sau build đạt 5/5.
- Kiểm cuối bằng `node node_modules/typescript/bin/tsc -p apps/gateway` thành công. Từ `apps/gateway`, `node --test test/tts.test.mjs test/tts-colab.test.mjs` đạt 35/35.
- Từ `apps/gateway`, kiểm kiểu hai script bằng `node ../../node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module NodeNext --lib ES2022,DOM,DOM.Iterable --types node,@fastify/jwt scripts/prebuild-tts.ts scripts/eval-tts-check.ts` thành công.
- Chạy script đo bằng `node --import tsx` với kho tạm và `fetch` giả, mỗi miền một WAV. Luật cũ và luật mới đều đạt 3/3 mẫu dương, lọt 0/3 mẫu khác câu và 0/3 mẫu gần giống. Gemini giả trả bản chép cho một WAV rồi báo 429 ở WAV thứ hai. Script tiếp tục với Whisper và in đúng độ phủ Gemini.
- Chưa đo trên WAV thật. Các thư mục kho TTS đã kiểm trong worktree và repo chính không có state gói `chung`. Phiên không chạy VieNeu hoặc Gemini thật, không đổi nội dung bài học, không commit hay đẩy.
- Lệnh đo trực tiếp từ `apps/gateway` là `node --import tsx scripts/eval-tts-check.ts --samples 60`. Có thể thêm `--stt2 gemini --stt2-delay-ms 4000`.
