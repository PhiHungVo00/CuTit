# Giao việc cho Codex: thiết kế lại giao diện (dự án 2, kèm dự án 4 và 1)

> Ngày: 04/12/2026. Viết từ phiên lập kế hoạch "học liệu". Người dùng muốn **thiết kế giao diện trước**, duyệt bản thiết kế, rồi mới viết spec, kế hoạch và code.
> Đọc trước: `AGENTS.md`, `docs/thiet-ke/NGUYEN-TAC-UI-UX.md`, tệp này.

## 1. Việc cần làm

Vẽ bản thiết kế (bản phác bấm được) cho:

1. **Dự án 2 (chính): màn bài học kiểu game.** Làm bài có cảm giác chơi game, cho **người lớn nước ngoài** học tiếng Việt. Hỏi người dùng muốn người học cảm thấy thế nào trước khi vẽ: thêm áp lực (tim, giới hạn) hay thêm vui (khen, hiệu ứng). Câu này đã hỏi nhưng chưa có câu trả lời.
2. **Dự án 4: bố cục máy tính riêng** cho bản web. Hiện bản web chỉ là khung điện thoại phóng to. Nên vẽ cùng lúc với dự án 2, để màn bài học có cả bản điện thoại lẫn bản máy tính.
3. **Dự án 1: hồ sơ** (tên, mã, ảnh đại diện) và **tạo nhân vật** kiểu Duolingo. Đã có bản phác hồ sơ cũ `docs/thiet-ke/ban-phac/ho-so.html`, nên xem lại thay vì vẽ từ đầu.

Thứ tự gợi ý: 2 → 4 → 1. Hỏi người dùng trước nếu muốn đổi.

## 2. Những gì đã có (đừng vẽ ngược lại)

**Màn bài học**
- Mã: `apps/mfe-path/src/session/SessionRunner.tsx`, `session/lessonSession.ts`, `LessonScreen.tsx`.
- Đã có:
  - thanh tiến độ;
  - phản hồi đúng/sai ngay sau mỗi câu (`packages/exercises/src/feedback.tsx`);
  - câu sai quay lại cuối bài (tối đa 2 lần);
  - XP, chuỗi ngày có "đóng băng";
  - màn chúc mừng có âm và rung (`apps/mfe-path/src/celebration.ts`, `useCountUp.ts`);
  - kiểm tra vượt unit (`TestOutScreen.tsx`);
  - ôn tập SM-2 (`ReviewScreen.tsx`).
- Chưa có: tim, combo đúng liên tiếp, Cu Tít phản ứng trong lúc làm bài, chuyển động giữa các câu, phần thưởng giữa chừng.

**Dạng bài:** 10 dạng hiện có trong `packages/exercises/src`: chọn nghĩa, nghe, điền, ghép câu, thanh điệu, nói, xưng hô, phương ngữ, tình huống, truyện. Dự án 3 thêm 4 dạng: **thẻ dạy, nhìn tranh, nghe chọn, ghép tiếng**. Xem spec `docs/superpowers/specs/2026-12-03-hoc-tu-dau-co-hinh-design.md`. Bản thiết kế phải phủ **cả 14 dạng**, ít nhất là khung chung cộng các dạng khác hẳn nhau (nói, ghép tiếng, thẻ dạy).

**Hệ thiết kế có sẵn**
- Màu và token: `packages/ui/src/theme.css`, tông đất: kem, rơm, xanh lá, nâu.
- Thành phần: `packages/ui/src/components/`.
- Biểu tượng: `packages/ui/src/icons/`.
- Linh vật: `packages/ui/src/mascot/CuTit.tsx`; ảnh mẫu `docs/thiet-ke/nhan-vat-mau-cu-tit.webp`.
- Bản phác cũ (cùng khuôn khung điện thoại HTML): `docs/thiet-ke/ban-phac/`, ví dụ `bong-bong-cu-tit.html`, `bo-cuc-tab.html`.

**Âm thanh và chuyển động**
- Có sẵn âm hiệu ứng và rung: `packages/shared/audio`, gọi qua `playSfx`, `haptic`.
- Có sẵn chuyển trang: `apps/host-shell/src/shell/viewTransition.ts`.
- Nghiên cứu: `docs/thiet-ke/NGHIEN-CUU-AM-THANH-CHUYEN-DONG.md`.

## 3. Ràng buộc bắt buộc

- **Người học là người lớn** (quyết định 21/11). Game hóa phải vui nhưng không trẻ con. Không ép bằng sự xấu hổ, không dùng mánh gây nghiện: không đếm ngược giả, không thông báo dọa mất chuỗi.
- **Song ngữ:** mọi chữ giao diện có tiếng Việt và tiếng Anh. Bản phác hiện tiếng Việt, nhưng chừa chỗ cho chữ tiếng Anh dài hơn. Nội dung học giữ tiếng Việt.
- **Trợ năng:**
  - dùng được bằng bàn phím;
  - tương phản đạt chuẩn (kiểm bằng axe ở `apps/host-shell/e2e/a11y.spec.ts`);
  - có chế độ **giảm chuyển động** (`prefers-reduced-motion`);
  - không báo đúng/sai chỉ bằng màu.
- **Nhẹ:** không thêm thư viện hoạt hình nặng vào gói đầu của app (`size-limit`). Ưu tiên CSS và SVG.
- **Offline:** màn bài học chạy được khi mất mạng.
- **Tim, nếu có:** phải quyết luôn chuyện hết tim thì sao. Hệ thống ôn SM-2 và "câu sai quay lại" đang có, không được làm hỏng.
- **Sáng và tối:** có cả hai chế độ.
- **Điện thoại và máy tính:** điện thoại vẽ theo khung Pixel 7. Máy tính từ khoảng 1280 px rộng.

## 4. Cần giao lại

1. Bản phác HTML trong `docs/thiet-ke/ban-phac/` (theo khuôn các tệp cũ), mỗi dự án một tệp:
   - `2-man-bai-hoc-game.html`: có vài phương án để người dùng bấm chọn;
   - `4-bo-cuc-may-tinh.html`;
   - `1-ho-so-nhan-vat.html`.
2. Ghi chú ngắn dưới mỗi bản phác: phương án nào, vì sao, đánh đổi gì, câu nào trong "12 câu tự hỏi" của `NGUYEN-TAC-UI-UX.md` đã kiểm.
3. **Không viết code app** ở bước này. Người dùng duyệt bản phác xong mới viết spec (`docs/superpowers/specs/`), duyệt spec, rồi mới viết kế hoạch (`docs/superpowers/plans/`). Quy trình 10 giai đoạn trong `AGENTS.md` mục 6.
4. Ghi một dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` cho mỗi việc đã làm.

## 5. Câu còn mở (hỏi người dùng)

- Muốn người học cảm thấy gì khi làm bài? Câu này quyết định có tim hay không.
- Cu Tít xuất hiện nhiều hay ít trong màn bài học?
- Nhân vật của người học (dự án 1) có hiện trong màn bài học không, hay chỉ ở hồ sơ?
