# Dựng thêm tiếng cho 40 câu thoại còn thiếu (d-u1..d-u3)

Phiên: Claude Code trên máy (nhận từ luồng dự án). Issue: #407. PR: #408.

## Đã làm
- `tools/tts-local/colab_batch.py`: một lô ghi được `"stt"` trong jobs.json (mặc định vẫn `medium`).
- Dựng trên GitHub Actions, giữ 3 giọng Trúc Ly / Ngọc Trân / Thùy Dung và `autoVerdict`: đợt 1 gồm 6 lượt cho 40 câu, đợt 2 gồm 8 lượt cho 14 câu. Nghe bằng `large-v3`.
- Đạt 31/40: Bắc 11/11, Trung 10/17, Nam 10/12.
- Bấm thử nút nghe trên app.becutit.me (Playwright, 3 bài × 3 miền, trước khi thêm tiếng mới): 77/77 câu có tiếng phát đúng tệp, 40 câu đọc bằng giọng máy, 0 sai.
- Chạy thử phát hành trên máy chủ: bản 9 -> 10, thêm 31, mất 0, đổi tệp 0.

## Chưa làm
- **Chưa phát hành.** Máy chủ thử vẫn ở bản 9. Chờ chủ dự án đồng ý. Trước khi ghi phải sao lưu ra tệp.
- Chưa nghe bằng tai, chưa thử trên máy thật.
- 9 câu vẫn đọc bằng giọng máy (7 Trung, 2 Nam), danh sách ở `~/.becutit/thoai-40/con-thieu.json` trên máy chủ dự án.

## Dữ liệu trên máy chủ dự án
- Gói chờ phát hành: `~/.becutit/thoai-40/dua-len` (31 tệp + `map.json`).

## Làm tiếp cùng ngày (PR #423)
- Phát hành bản 10 (chủ dự án đồng ý): 108/117 câu có tiếng.
- Chủ dự án muốn hết giọng máy: dựng 9 câu còn lại theo từng vế (đúng luật duyệt vế của `runPrebuild`), 4 cách ghi dấu câu x 4 lượt, `large-v3`. Đạt thêm 4.
- Sao lưu ra tệp rồi phát hành bản 13 (trên bản 12, thêm 4, mất 0, đổi tệp 0). Bấm thử trên app: 112/117 câu phát đúng tệp, 5 giọng máy, 0 sai.
- 5 câu giọng Trung còn lại: 3 bản tốt nhất mỗi câu ở `~/.becutit/nghe-duyet/` (mở `nghe.html`), chờ chủ dự án nghe chọn. Chưa tự duyệt câu nào.
- Lỗi "cô/bác" ở nhập vai sc5: đã hết từ bản máy chủ `thu-ha-tang-10`; thử AI máy chủ 6 lượt đều xưng "bác".
- Chủ dự án nghe và chọn bản `a` cho cả 5 câu. Sao lưu rồi phát hành bản 14 (trên bản 13, thêm 5, mất 0, đổi tệp 0). Bấm thử trên app: **117/117** câu phát đúng tệp, 0 giọng máy.
