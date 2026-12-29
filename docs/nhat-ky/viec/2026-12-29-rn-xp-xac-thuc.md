# 29/12/2026 · App React Native: nộp lượt XP xác thực và chuỗi cùng bạn

- **Phiên:** Claude (kênh đồ-án-mobile). Issue #512, nhánh `claude/rn-xp-xac-thuc-20261229`, xếp trên #511.
- **Lỗi:** app RN hiện bảng "Thi đua XP" và "Chăm chỉ" nhưng bài học không mở lượt chấm nào. Người học trên app mới luôn 0 điểm ở hai bảng, dù web tính đủ.
- **Sửa:** `apps/mobile/src/lesson/verifiedProof.ts` làm đúng luồng của `startVerifiedXp.ts` và `startDiligence.ts` trên web:
  - Chỉ mở lượt khi là tài khoản (không phải khách) đã bật chia sẻ; mất mạng hay máy chủ tắt thì bài học vẫn chạy bình thường.
  - App chỉ gửi đáp án lần đầu, máy chủ tự chấm. Làm lại câu sai không ghi đè đáp án đầu.
  - Bài dở lưu kèm lượt đang mở và đáp án đầu, vào lại thì dùng tiếp; khác tài khoản, khác lựa chọn chia sẻ hoặc quá 29 ngày thì mở lượt mới.
  - Câu nói gửi kèm số lượt trong lần chấm sẵn có. Câu thanh gửi bản ghi đầu tiên. Cả hai chỉ khi đang đồng ý ghi âm; rút đồng ý thì hủy bản đang gửi.
  - Kiểm tra vượt unit tính XP, không tính chuỗi cùng bạn. Ôn tập không tính.
- **Lệch web sửa kèm:** câu xếp chữ chỉ cho bấm "Kiểm tra" khi đã đặt đủ mảnh.
- **Không đổi:** Gateway, contract, web, cách cộng XP trong máy.
- **Kiểm:** `verifiedProof.test.ts` (mở, nộp, dùng lại, hết hạn, đồng ý ghi âm, chuỗi cùng bạn), thêm 2 bài vào `legacyDraftResume.test.tsx` chạy `SessionRunner` thật. Phiên này không tải được npm nên Jest và kiểu chạy trên CI của PR.
- **Chưa kiểm:** hai tài khoản thật trên hai điện thoại với máy chủ thật.
- **Lưu ý:** bài dở lưu trước bản này không có đáp án của các câu đã làm, nên những câu đó không được tính.
