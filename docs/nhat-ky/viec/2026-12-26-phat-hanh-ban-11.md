# Dựng thêm tiếng, phát hành kho bài bản 11, sửa bài Chính tả cho người tắt Bài nghe (26/12/2026)

Phiên: Claude Code trên máy (nối tiếp luồng dự án). Issue: #421 (Chính tả), #415 (Tô chữ).

## Tiếng và phát hành
- 8 câu đoạn đọc còn thiếu: chạy 10 lượt trên GitHub Actions (run 51924328362), người nghe lại là Whisper `large-v3` thay cho `medium`; luật duyệt không đổi. Đạt 7, đoạn đọc 47/48. Còn "Em thích ngồi dưới gốc bưởi nghe chim hót." (u0f, miền Nam), app đọc bằng giọng máy.
- Phát hành bản 11 (chủ dự án: "dựng thêm rồi mới phát hành"), không cập nhật hay khởi động lại Gateway. Thêm truyện st4–st7, sửa u0d–u0g, thêm 47 mục tiếng; không mục tiếng cũ nào mất hoặc đổi.
- Sao lưu trước khi ghi: `~/.becutit/sao-luu/sao-luu-truoc-doc-doan-20261226.json`. Script: `~/.becutit/tools/phat-hanh-doc-doan.mjs`.
- Đã kiểm trên app.becutit.me (Chrome, khung 412×915): u0dl13, u0dl14, u0gl7 mở được, tệp tiếng trả 200. Chưa nghe bằng tai, chưa thử máy thật.
- Gateway đang chạy chưa gồm dòng XP kiểm chứng cho đoạn đọc (cần cập nhật Gateway).

## Bài Chính tả (chờ duyệt ảnh)
- Bài ghép tiếng không có ảnh tính là bài nghe: tắt Bài nghe thì không gặp, có nút "Không nghe được lúc này". Phần sửa do agy `gemini-helium-high` viết.
- Ảnh: `docs/nhat-ky/anh/2026-12-26-chinh-ta-bo-qua/so-sanh.png`.
- Chủ dự án yêu cầu nút bỏ qua to bằng nút "Kiểm tra": đo trên pixel-7 (358×46) và 320px (266×46), hai nút bằng nhau. Ảnh `nut-bang-nhau.png` cùng thư mục.
- Test: `buildIntro.test.ts` (không đụng) quá hạn 5 giây trên máy đang tải; chờ CI.

## Nét chữ mẫu (chờ duyệt ảnh)
- Codex tài khoản cá nhân vẽ đủ 29 chữ + 5 dấu (chỉ trả JSON, không chạy lệnh vì sandbox của `.codex-personal` từ chối mọi lệnh).
- Ảnh: `docs/nhat-ky/anh/2026-12-26-net-chu-mau.png` (trái: phông Playwrite VN để so, phải: nét của app).
- Commit `5743e949` còn ở worktree nhánh `claude/project-thread-k7p5yl`, chưa đẩy.

## Sau rà mã (`/code-review high 422`)
- App không hiện ảnh ở bài ghép tiếng, nên mọi bài ghép tiếng là bài nghe (đã bỏ điều kiện "không có ảnh"); tệp `SessionRunner.tsx`, `AssembleExercise.tsx` và test.
- Bài kiểm tra vượt unit mà mọi câu đang tắt: câu báo "chưa vượt cấp" nhắc bật lại Bài nghe/Bài nói (chỉ đổi chữ trong `i18n.ts`, để không vượt trần gói của màn kiểm tra).
- Còn lại (chưa sửa): tắt Bài nghe thì mở bài toàn câu nghe là tính xong một bài, không XP.
- CI "Chuỗi cùng bạn ON" đỏ vì trần dung lượng, đỏ trên mọi nhánh, không do PR này.
