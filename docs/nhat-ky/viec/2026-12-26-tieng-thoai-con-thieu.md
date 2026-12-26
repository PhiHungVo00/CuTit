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
