# 2026-12-30 — Thiết kế lại màn Thông báo và nút chuông (issue #574)

## Đã làm

Thiết kế lại màn `/thong-bao` và nút chuông trên thanh `TabStudyBar` theo đúng quy tắc chủ dự án (chỉ theme sáng, desktop 3 cột, 320 px không tràn ngang, vùng chạm ≥ 44 px, chữ vi + en qua `defineMessages`, dùng bộ nhân vật Cu Tít đã duyệt `CU_CAST` + `#cu-letter-note-prop`):

1. **CSS lười riêng cho màn Thông báo** — [`apps/host-shell/src/screens/thong-bao/notifications.css`](../../../apps/host-shell/src/screens/thong-bao/notifications.css)
   - Nạp duy nhất từ `NotificationsRoute.tsx` (Vite tách thành `dist/assets/NotificationsRoute-*.css`, bỏ import `@vietlearning/ui/cu-know.css` nên không cộng vào `cu-know` hay gói đầu `index-*.css`).
   - Toàn bộ class có tiền tố `.cu-notif-*` để không rò sang màn khác.
   - Hỗ trợ giảm chuyển động cho cả `prefers-reduced-motion: reduce` lẫn `html[data-reduced-motion='true']`.
   - Quy tắc co giãn theo `@container (width <= 380px)` để 320 px không tràn ngang.

2. **Đầu màn thương hiệu, thẻ màu theo loại, nhóm Mới/Đã xem, bộ lọc chip, trạng thái trống vui** — [`apps/host-shell/src/screens/thong-bao/NotificationsRoute.tsx`](../../../apps/host-shell/src/screens/thong-bao/NotificationsRoute.tsx)
   - Đầu màn nền xanh thương hiệu gradient (`#245e49` → `#1d4d3b` → `#2f745a`), ảnh `CU_CAST.wave` kèm lá thư `<CuProp id="letter-note" />`, số chưa đọc lớn trong huy hiệu vàng kem (`#ffdf96`) có chấm đỏ nhịp nhẹ, nút **Đánh dấu đã xem** (chỉ hiện khi còn mục đánh dấu cục bộ được).
   - Mỗi thông báo là một thẻ có ô biểu tượng màu + nhãn loại tự vẽ SVG theo loại:
     - `friend` (Kết bạn): xanh dương dịu (`#e3eff5` / `#1d5a7a`), nút **Xem lời mời**.
     - `avatar` / `name` (Hồ sơ): cam đất dịu (`#fbede6` / `#8f331f`), nút **Đổi ảnh** / **Đổi tên**.
     - `feedback` (Góp ý): tím dịu (`#ede7f7` / `#55327d`), nút **Xem trả lời**.
     - `announcement` (Bản tin): vàng ấm (`#fdf1cf` / `#6b4208`), nút **Mở ngay**.
   - Thẻ chưa đọc nổi bật hơn với nền xanh nhạt `#f2f8ef`, viền xanh đậm, thanh nhấn trái đỏ `#b83a28`, chấm đỏ trên ô biểu tượng và nhãn `Chưa đọc` / `Unread`.
   - Nhóm theo **Mới** và **Đã xem** (có số lượng).
   - Bộ lọc chip theo loại (hiện khi có từ 2 loại thông báo trở lên, cuộn ngang gọn trong khung, vùng chạm ≥ 44 px).
   - Trạng thái tải (skeleton), ngoại tuyến (`CU_CAST.think` + nút **Thử lại**), trống vui (`CU_CAST.happy` + một câu khích lệ + nút chính **Học bài ngay** dẫn tới `/`).
   - Giữ nguyên khung `.cu.cu-screen` + `.workspace` để giữ bố cục desktop 3 cột.

3. **Hỗ trợ đánh dấu đã xem tất cả đồng bộ trong tab** — [`apps/host-shell/src/screens/thong-bao/useInbox.ts`](../../../apps/host-shell/src/screens/thong-bao/useInbox.ts)
   - Tách `saveSeen`, thêm `markAllInboxItemsRead` (bỏ qua mục `feedback` vì trạng thái chưa đọc do máy chủ quản lý) và phát sự kiện `becutit:notifications-read` để `useInbox` cập nhật ngay trong cùng tab.

4. **Chuông và huy hiệu số đỏ nổi bật hơn (không phình gói đầu)** — [`apps/host-shell/src/shell/TabStudyBar.tsx`](../../../apps/host-shell/src/shell/TabStudyBar.tsx), [`apps/host-shell/src/screens/thong-bao/NotificationCount.tsx`](../../../apps/host-shell/src/screens/thong-bao/NotificationCount.tsx)
   - Thay emoji `🔔` bằng biểu tượng SVG chuông tự vẽ trong ô vàng kem viền ấm (`34×34`), nằm trong `<Link>` vùng chạm ≥ 44×44 px.
   - `NotificationCount` dùng huy hiệu số đỏ (`#b83a28`, chữ trắng `#fffdf4`, viền cắt nền `#fffefd`) gắn góc trên bên phải chuông.
   - Dùng inline style trong 2 chunk lười (`TabStudyBar` + `NotificationCount`) nên **không** thêm lớp Tailwind mới vào `index-*.css` và **không** thêm mã vào `app-*.js`.

5. **Cập nhật test đơn vị & e2e**:
   - [`apps/host-shell/src/screens/thong-bao/NotificationsRoute.test.tsx`](../../../apps/host-shell/src/screens/thong-bao/NotificationsRoute.test.tsx): kiểm nhóm Mới/Đã xem, bộ lọc chip, nhãn hành động, nút Đánh dấu đã xem bỏ qua góp ý máy chủ, trạng thái trống có nút hành động và ngoại tuyến có nút Thử lại.
   - [`apps/host-shell/src/shell/TabStudyBar.test.tsx`](../../../apps/host-shell/src/shell/TabStudyBar.test.tsx): kiểm liên kết chuông `/thong-bao` và biểu tượng SVG.
   - [`apps/host-shell/e2e/thong-bao.spec.ts`](../../../apps/host-shell/e2e/thong-bao.spec.ts): giả lập đủ 4 nguồn thông báo đúng schema Zod, kiểm chuông + số chưa đọc + thẻ màu/nút hành động + lọc chip + đánh dấu đã xem + giảm chuyển động + 320 px không tràn ngang + desktop 3 cột + ca trạng thái trống vui.

## Số đo CSS & đề xuất `size-limit` (chưa tự sửa `.size-limit.cjs`)

- Tệp mới `apps/host-shell/src/screens/thong-bao/notifications.css`:
  - Chưa nén: **12.596 B** (gzip: **3.112 B**).
  - Ước tính sau khi Vite minify (bỏ comment + khoảng trắng): **10.269 B** (gzip: **2.669 B**).
- Đề xuất cập nhật `apps/host-shell/.size-limit.cjs` (sau khi người điều phối build thật để xác nhận số byte thực tế):
  1. Thêm `'!dist/assets/NotificationsRoute-*.css'` vào `path` của mục `'CSS lười theo nhóm màn'`.
  2. Thêm mục trần riêng:
     ```js
     { name: 'CSS lười màn Thông báo (NotificationsRoute)', path: 'dist/assets/NotificationsRoute-*.css', limit: '2.9 kB', gzip: true }
     ```

## Đã kiểm (tĩnh bằng Node.js, không cần `node_modules`)

- Tương phản màu WCAG AA: toàn bộ 19 cặp màu (tiêu đề/nhãn/huy hiệu đầu màn kể cả nền mờ trên gradient sáng nhất `#2f745a`, huy hiệu chuông, nhãn loại, nhãn chưa đọc, nút hành động, tiêu đề/mô tả thẻ) đạt **5,47:1 – 11,56:1** (≥ 4,5:1).
- Cân bằng ngoặc `{`/`}` của `notifications.css`: **83 / 83**.
- Đối chiếu khóa `defineMessages` trong `NotificationsRoute.tsx`: **34 khóa vi / 34 khóa en**, khớp 100%, không thiếu hoặc dư khóa.
- Đối chiếu schema Zod thực tế cho dữ liệu giả trong `e2e/thong-bao.spec.ts` (`FriendRequestSchema`, `ProfileNoticeSchema`, `MyFeedbackSchema`, `AnnouncementListResponseSchema`).
- Kiểm `git status -s`: chỉ sửa/tạo các tệp thuộc phạm vi `/thong-bao`, `TabStudyBar`, test/e2e và nhật ký này; không đụng `apps/mobile`, migration, `package.json`, `pnpm-lock.yaml`, `.size-limit.cjs`.

## Chưa kiểm (worktree chưa có `node_modules` và `packages/*/dist`)

- Chưa chạy `pnpm --filter @vietlearning/host-shell test` (`vitest`).
- Chưa chạy `pnpm --filter @vietlearning/host-shell build`, `pnpm --filter @vietlearning/host-shell size` (số đo CSS thực tế từ Vite build).
- Chưa chạy Playwright `e2e/thong-bao.spec.ts` và chưa chụp/mở kiểm ảnh render thực tế (`thong-bao-320.png`, `thong-bao-desktop.png`, `chuong-320.png`, `thong-bao-empty-320.png`).
- Lưu ý: cần kiểm tra tên tệp CSS thực tế Vite xuất ra khi build `NotificationsRoute.tsx` (thường là `dist/assets/NotificationsRoute-*.css`) trước khi chốt dòng loại trừ trong `.size-limit.cjs`.
