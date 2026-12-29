# 29/12/2026 · Ba API cuối cùng của Gateway hết trả dữ liệu mẫu

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/bo-du-lieu-mau-gateway-20261229`.
- **Lỗi cũ:** `POST /v1/practice/generate` luôn ra một câu cố định, `POST /v1/practice/grade` luôn chấm đúng, `GET /v1/pitch/reference/:id` luôn trả thanh sắc. App không gọi ba địa chỉ này nên người học không bị ảnh hưởng, nhưng trái quy ước 27–28/12 là không trả kết quả giả.
- **Nay:**
  - Ra đề trắc nghiệm hoặc điền từ lấy từ kho từ đã duyệt của bản phát hành mới nhất, bỏ từ trùng nghĩa. Không gọi AI, không trừ hạn mức.
  - Chấm theo đúng từ trong mã đề, chuẩn hóa NFC và chữ hoa. Mã lạ trả 404.
  - Dạng nghe, đọc lại, ghép câu làm trên máy nên trả 422 `drill_type_unavailable`.
  - Đường cao độ lấy từ `tones.json`, nhận mã thanh (`sac`) hoặc một tiếng (`má`).
- **Chưa dùng tới:** tham số `topic` và `level` của `generate`, vì kho từ chưa gắn chủ đề và cấp độ.
- **Tệp:** `apps/gateway/src/services/practice/drills.ts` (mới), `routes/practice.ts`, `routes/content.ts`, test `practice-drills.test.mjs`. Không đổi hợp đồng, giao diện, dữ liệu.
- **Đã kiểm:** xem CI của PR.
