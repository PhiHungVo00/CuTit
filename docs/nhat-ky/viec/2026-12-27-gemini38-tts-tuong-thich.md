# 27/12/2026 – Tương thích Gemini 3.8 TTS

- Phiên: Dot – sửa nhỏ, nhánh `dot/gemini38-tts-tuong-thich-20261227`.
- Nguyên nhân: cấu hình đã có model Gemini 3.8 nhưng adapter gửi chỉ dẫn như phần văn bản cần đọc và dùng kiểu chọn giọng cũ. Gemini 3.8 đọc nguyên văn, còn chỉ dẫn giọng ở metadata.
- Phạm vi: `apps/gateway/src/providers/tts.ts` (riêng adapter Gemini) và `apps/gateway/test/tts.test.mjs`. Không thay đổi interface, factory, provider local, mặc định TTS, API, UI, dữ liệu âm thanh đã dựng sẵn hay công việc local TTS đang giữ tại #379.
- Hai model 3.8 dùng văn bản nguyên văn + metadata, cấu hình giọng/định dạng mới, phiên bản khóa cache d9-v2. Model cũ giữ nguyên director prompt, API và d9-v1. Kiểm WAV PCM16 mono 24 kHz, kích thước chunk đầy đủ; không bọc WAV hai lần. PCM thô tương thích được kiểm format trước khi bọc WAV. Từ chối redirect HTTP ở adapter Gemini để không chuyển tiếp header khóa sang URL khác.
- Nguồn chính thức: [Hướng dẫn Gemini TTS REST](https://aistudio.google.com/docs/speech-generation?generate-content=true), [định dạng audio và model](https://aistudio.google.com/docs/speech-generation?generate-content=true#audio-output-formats).
- Kiểm tại bản sao cloud cô lập từ main `fd0ccc85`: build các package phụ thuộc và Gateway TypeScript thành công; `node --test test/tts.test.mjs` **46/46** đạt, gồm 2 ca mới cho 3.8, WAV rút ngắn/sai định dạng, model cũ, route/audio/cache và ứng viên dựng sẵn. Sau khi bổ sung chặn redirect, build Gateway lại và chạy 5 ca tập trung Gemini/legacy/cấu hình: **5/5** đạt. Harness cô lập dùng fixture tổng hợp giả (không phải giọng thật): route 200, GET WAV 200, đúng một lần fetch giả lập, lần đọc thứ hai trúng cache, WAV PCM16 mono 24 kHz. Tất cả gọi nhà cung cấp dùng phản hồi giả lập trong test; không dùng khóa thật, không gọi API bên ngoài.
- Chưa kiểm: CI trên PR; phát âm/ngữ điệu thực tế của dịch vụ. Không bật TTS mặc định, không triển khai, không gửi dữ liệu học viên sang dịch vụ miễn phí. Thử thật riêng phải có xác nhận phạm vi và giới hạn gọi dịch vụ, không dùng dữ liệu cá nhân.
- Trạng thái: đã viết và kiểm thử cô lập; chờ CI/rà soát trước khi gộp.


## Kiểm lại sau CI đầu của #481 (27/12)

- [CI 52132684819](https://github.com/PhiHungVo00/CuTit/actions/runs/52132684819): core Gateway 1416 đạt, 1 lỗi, 16 bỏ qua theo cấu hình cũ; Postgres 1432 đạt, 1 lỗi. Cả hai lỗi duy nhất ở `content-ai-smoke.test.mjs` (CLI smoke quota: chờ exit 1 nhưng nhận 0); các ca Gemini 3.8, WAV và route/cache đều đạt.
- Nguyên nhân: fixture giả lập quota cũ tìm chữ Central trong văn bản director prompt, nhưng Gemini 3.8 gửi lời đọc nguyên văn, chỉ dẫn vùng ở `speech_metadata.style`; quota giả không được kích hoạt.
- Chỉ sửa fixture test: đối chiếu 3 câu nguyên văn với metadata vùng, giả lập đúng quota cho câu Trung; giữ nguyên mọi ca 503/quota/đầu ra sai/thành công, các kỳ vọng exit/nhãn và fixture PCM. Kiểm thêm 2 câu Bắc/Nam vẫn trả WAV, câu Trung không báo thành công khi hết quota. Không sửa adapter hay script smoke thật trong lượt này.
- Tái hiện chính xác trước sửa: ca CLI đơn lẻ lỗi 0 != 1. Sau sửa, chạy nguyên `content-ai-smoke.test.mjs`: 15/15 đạt, không bỏ qua; chạy lại nguyên `tts.test.mjs`: 46/46 đạt, không bỏ qua. Chạy cô lập với fetch giả lập và không dùng khóa thật; chưa gọi nhà cung cấp, chưa triển khai. CI mới vẫn bắt buộc.
