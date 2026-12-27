# Bài bị bỏ hết câu không còn tính là xong (26/12/2026)

Phiên: Claude Code trên máy (luồng dự án). Issue #430.

- Lỗi: tắt Bài nghe/Bài nói rồi mở bài chỉ gồm câu loại đó thì bài vẫn được ghi là xong với 0 XP. Ôn lỗi cũng báo xong +0 XP và ăn mừng.
- Sửa: `LessonScreen` dùng lại thẻ "chưa xong" (không còn câu để dành thì ghi "Bài này chưa tính là xong"); `ReviewScreen` không cộng XP, không ăn mừng, ghi lý do. Bài chỉ có thẻ dạy vẫn xong như cũ.
- Test: `celebration.test.tsx` (2 test mới), `ReviewUnscored.test.tsx`; mfe-path 179/179, build 22/22, size không mục nào vượt, ranh giới MFE 0 vi phạm.
- Ảnh: `docs/nhat-ky/anh/2026-12-26-bai-chua-tinh-xong.png` (Edge, khung Pixel 7).
- Chưa kiểm: trên máy thật.
