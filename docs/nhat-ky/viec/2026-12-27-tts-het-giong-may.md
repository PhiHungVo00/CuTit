# Gói tiếng "chung": giảm câu phải dùng giọng máy (26–27/12/2026)

Phiên Claude luồng âm thanh ba miền. Chủ dự án: "sửa cho hết giọng máy nhé", rồi "bạn tự quyết đi" (không nghe chọn bằng tai).

## Đã làm
1. Dựng lại gói `chung` nhiều lượt (`--max-tries 12`, Gemini nghe thứ hai cách 7 s). Gói nay 523 câu vì main thêm câu mới.
2. PR #439 (agy Gemini Helium viết, Claude rà): giữ 3 bản ứng viên cho câu bị loại, trang `review/chon.html`, cờ `--candidates`, `--pick-file`. Test 42/42, CI xanh.
3. Dựng 3 bản cho 91 câu còn loại (Bắc 12, Trung 52, Nam 27).
4. Gemini nghe mù (không được báo câu mong đợi) từng bản, 188 lần gọi, chấm bằng `autoVerdict` hiện có (đã đo ở PR #420: 0/120 bản sai lọt). 50 bản đạt, nhưng chỉ nhận **32 bản khớp cả dấu thanh** (`khớp nguyên văn` 28, `cặp từ địa phương` 4). Bỏ 18 bản chỉ đạt nhờ "lệch thanh do STT", vì với câu Whisper đã loại thì không có bằng chứng thanh đúng. Không nhận bản nào chỉ vì "đỡ tệ nhất".
5. Áp dụng bằng `--pick-file`, rồi sửa nhãn trong state thành `checkedBy: gemini`, `rule: "Gemini nghe mù bản ứng viên: …"`.
6. Máy chủ thử: sao lưu `tts-packs-truoc-2712.tgz` (gói + 21 WAV bị ghi đè), `noi-dung-truoc-am-thanh-20261227.json`, `blob-goi-truoc-am-thanh-20261227.tgz` trong `/var/lib/becutit`; tải 135 WAV + 3 gói; phát hành **bản 16** trên bản 15 (bài không đổi, 0 câu mất tiếng, 0 câu Trung/Nam dùng giọng Bắc).
   - Script cũ `/tmp/phat-hanh-am-thanh.mjs` dùng bản Gateway cũ `/tmp/gw-364` báo 20 lỗi giả với nội dung mới. Dùng bản `-2` chạy code đang triển khai (`GW_DIR=/opt/becutit/current/apps/gateway/`, `previewRelease(tx,{blob,mediaDir})`).

## Kết quả (gói chung, 523 câu)
| Miền | Đạt trước | Gemini nghe mù nhận thêm | Đạt nay | Còn giọng máy |
|---|---|---|---|---|
| Bắc | 511 | 7 | 518 | 5 |
| Trung | 471 | 12 | 483 | 40 |
| Nam | 496 | 13 | 509 | 14 |

## Đã kiểm
- Manifest `version` 16; gói phục vụ 518/483/509 khóa; mọi khóa trong gói có WAV; WAV mới trả 200.

## Chưa làm / còn lại
- 59 câu vẫn dùng giọng máy (nhiều câu dài kính ngữ, từ ngắn miền Trung). Cách tiếp: thêm bộ nghe thứ ba (PhoWhisper, cần tải mô hình, chờ chủ dự án cho phép) hoặc chủ dự án nghe chọn bằng trang `chon.html`.
- PR #439 chưa gộp (chế độ tự động chặn lệnh gộp).
- Sao lưu state máy cục bộ: `codex-212/apps/gateway/.data/tts-state-truoc-ung-vien-2612.tgz`, `tts-state-truoc-chon-2712.tgz`.

## Bổ sung 27–30/12: PhoWhisper làm bộ nghe thứ ba (bản 17)
- Chủ dự án cho tải (27/12 16:13) và tự đăng nhập Hugging Face. Mô hình `vinai/PhoWhisper-medium` (BSD-3) đổi sang CTranslate2 int8 ở `~/.becutit/models/phowhisper-medium-ct2` (775 MB); thư viện đổi mô hình ở venv riêng `~/.becutit/pw-conv`, không đụng venv giọng.
- Đo trước trên 60 bản đã đạt (20 mỗi miền) với 3 loại mẫu sai: khác câu, đổi một phụ âm đầu, đổi một dấu thanh. Luật chặt (`khớp nguyên văn` hoặc `cặp từ địa phương`):
  - nhận khi một trong hai lượt (tham lam, beam 5) đạt: đúng 33/60, lọt 0/60 khác câu, **1/54 đổi phụ âm** ("một ngọt"), 0/60 đổi thanh → không dùng;
  - nhận khi **cả hai lượt** đạt: đúng 25/60, lọt 0/60, 0/54, 0/60 → dùng cách này.
- Chọn được 12 câu (Bắc 3, Trung 6, Nam 3). Nhãn state: `checkedBy: phowhisper`, `rule: "PhoWhisper nghe mù bản ứng viên: khớp nguyên văn cả hai lượt"`.
- Máy chủ: sao lưu `tts-packs-truoc-2712b.tgz`, `noi-dung-truoc-am-thanh-20261230.json`, `blob-goi-truoc-am-thanh-20261230.tgz`; phát hành **bản 17** trên bản 16 (bài không đổi, 0 mất tiếng, 0 thay giọng Bắc). Gói phục vụ 521/489/512; 12 WAV mới trả 200.
- Còn giọng máy: Bắc 2, Trung 34, Nam 11 (47 câu).
