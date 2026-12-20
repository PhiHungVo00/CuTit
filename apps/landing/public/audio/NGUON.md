# Nguồn âm thanh trang giới thiệu

Ô “Một câu, ba miền” (dự án 7, spec `docs/superpowers/specs/2026-11-21-trang-gioi-thieu-design.md` mục 5.1). Tệp tạo bằng `apps/landing/scripts/lay-am-thanh.mjs`; không gọi Gateway lúc chạy.

| Mục | Giá trị |
|---|---|
| Câu | **“Chào bạn, bạn ăn cơm chưa?”** (đúng câu chữ trên trang, `messages.ts` mục `ba.sentence`) |
| Miền Bắc → tệp | `ba-mien-bac.{ogg,mp3}`, giọng **Trúc Ly** (nữ) |
| Miền Trung → tệp | `ba-mien-trung.{ogg,mp3}`, giọng **Ngọc Trân** (nữ) |
| Miền Nam → tệp | `ba-mien-nam.{ogg,mp3}`, giọng **Thùy Dung** (nữ) |
| Mô hình TTS | VieNeu-TTS v3 Turbo (Apache-2.0), chạy trên máy, dựng lại ngày 2026-12-20 |
| Kiểm | Luật tự động của dự án (`autoVerdict`, D9): STT chép khớp nguyên văn hoặc khớp khi bỏ dấu thanh. **Người nghe chưa duyệt** từng tệp. |
| Chuyển đổi | ffmpeg: ogg = Opus 48 kbps mono; mp3 = 64 kbps mono; bỏ metadata |
| Dung lượng | ogg 9–10 kB, mp3 13–15 kB (trần 40 kB) |
| Kho gốc | Dựng riêng cho trang này bằng `tools/tts-local`, không nằm trong kho âm thanh khóa học |

Lưu ý:
- Mô hình gắn **watermark không nghe thấy** mặc định (D9, giữ nguyên).
- Giọng do mô hình tổng hợp, không phải người thật đọc; không có nguồn giọng riêng nào bị sao chép.
- Tệp chỉ dùng trong trang giới thiệu; nếu đổi câu thì chạy lại script với `--cau "<câu mới>"`.

## Nghe làng quê

- `sang-lang.ogg`: bản **Sáng làng** dài 67,2 giây, chép nguyên từ `apps/host-shell/public/audio/nhac/sang-lang.ogg`. Nhạc do dự án tổng hợp; lớp chim `park_ambience_birds.wav` của Thimras, [Park ambiences](https://opengameart.org/content/park-ambiences), CC0. Xem `docs/thiet-ke/am-thanh/v3/{README.md,tao-am.py,nguon.json}`.
- `sang-lang.mp3`: bản dự phòng cho trình duyệt không phát được Opus. Tạo lại ngoại tuyến trong thư mục này bằng `ffmpeg -i sang-lang.ogg -map_metadata -1 -ac 1 -c:a libmp3lame -b:a 64k -write_id3v1 0 -id3v2_version 0 sang-lang.mp3`.
- Trình duyệt chỉ tải một định dạng khi người nghe bấm nút. Không tự phát, không tải trước hay gọi Gateway.
