# #212 · Ảnh kiểm cùng bản app trên localhost

Quyền riêng tư: trái dùng nguyên văn trước chỉnh sửa, phải dùng nguyên văn mới; cả hai là lúc cờ bật. Bạn bè: trái là cờ tắt, phải là cờ bật, với hai hồ sơ giả Lan/Mai. Không có người dùng thật, khóa, bản ghi âm hoặc nhà cung cấp AI. Chiều rộng là viewport tính bằng CSS px; hình 1280 của phần Chăm chỉ bên phải cắt riêng thẻ để nhìn điểm dễ hơn.

| Màn hình | 390 px | 1280 px |
|---|---|---|
| Quyền riêng tư · VI | [Ảnh](quyen-rieng-tu-vi-390.webp) | [Ảnh](quyen-rieng-tu-vi-1280.webp) |
| Quyền riêng tư · EN | [Ảnh](quyen-rieng-tu-en-390.webp) | [Ảnh](quyen-rieng-tu-en-1280.webp) |
| Bạn bè · Chăm chỉ | [Ảnh](cham-chi-390.webp) | [Ảnh](cham-chi-1280.webp) |
| Chăm chỉ · Ngừng chia sẻ khi tắt cờ | [Ảnh](thu-hoi-tat-co-390.webp) | [Ảnh](thu-hoi-tat-co-1280.webp) |

Kiểm Chromium: không tràn ở 320/390/1280 và axe thẻ Chăm chỉ ở 320. Ảnh nút rút khi cờ tắt dùng phản hồi fixture để tái hiện một tài khoản đã chia sẻ; kiểm riêng của Gateway dùng chung DB giữa hai cấu hình ON/OFF và xác minh rút thật, mất vé, không mở lại. Ca bật đối chiếu XP do Gateway chấm cho bài đầu và bài vượt, thử mất kết nối tra cứu bảng và rút chia sẻ. Không chứng nhận thiết bị thật/production. Độ bao phủ 12 + 3 × 3 miền nằm trong kiểm Gateway với WAV tổng hợp và STT tiêm riêng vào kiểm thử.
