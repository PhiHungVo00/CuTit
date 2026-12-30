# Hướng dẫn chiếu sáng trên web

Ngày 30/12/2026 · Phiên Codex · Issue #599 · Nhánh `claude/project-thread-kcymql`

## Thay đổi

- Dùng `LearnerSpotlight` cho Học, Luyện tập, Cu Tít chat, Bạn bè, Hồ sơ, Ôn tập, Phát âm, Ghép câu, Xưng hô, Nhập vai và bài học. Mặt nạ đen 80%, mục được rọi có viền vàng. Nút Bỏ qua, Escape và sự kiện Back đóng tour. Khi đổi trang, tour cũ được gỡ khỏi cây giao diện.
- Đích dùng `data-tour`. Bộ máy cuộn đến đích của từng bước, bỏ qua đích thiếu hoặc ẩn, đợi hộp thoại hoặc màn chào đóng, chỉ ghi cờ đã xem khi mở được vùng rọi. Giữ khóa `becutit.learner-tour` của Học, dùng `becutit.tour.<id>` cho các màn còn lại. Tour bài học chỉ có đích trước khi bắt đầu tương tác với hoạt động đầu tiên.
- Trang `/huong-dan` cho tìm kiếm không dấu, mở lại tour từ danh sách và tiêu thụ yêu cầu qua route state. Các mục tra cứu còn lại thu gọn từng mục. Mục Bài học dùng bài đầu `/bai-hoc/u0al1` và tôn trọng điều kiện của phiên bài đang dở.
- Câu chữ Việt–Anh lấy qua `useAppPageText('page-guide')`. Mỗi khóa `tour...` có một dòng cho mỗi bước, dạng `Tiêu đề | Mô tả`. Chữ tương ứng trong bản đóng gói dự phòng khi bản phát hành thiếu một phần. Trang quản trị lấy danh sách khóa từ `APP_PAGE_MESSAGES`. Dữ liệu giữ mã `page-guide` cũ và có 99 khóa ở mỗi ngôn ngữ, trong giới hạn 100 của hợp đồng.
- JS và CSS của bộ máy vẫn đi qua import lười `LearnerSpotlight`, thuộc mục **Hướng dẫn tương tác (lazy JS + CSS)**, trần 4,5 kB gzip. Gói đầu giữ danh sách route, phép kiểm cờ và điểm import lười. Các trần trong `apps/host-shell/.size-limit.cjs` giữ nguyên.

## Tệp

- Host shell · `App.tsx`, `TabBar.tsx`, `WelcomeSheet.tsx`, `welcomeFlag.ts`, `pageTourId.ts`, `LearnerSpotlight.tsx`, `learner-spotlight.css`, `PracticeHub.tsx`, `LearnerGuideRoute.tsx`, `learner-guide.css`.
- Đích trong MFE · `ChatScreen.tsx`, `ChatHeader.tsx`, `RoleplayScreen.tsx`, `HonorificMatrixScreen.tsx`, `FriendsScreen.tsx`, `InviteCard.tsx`, `ProfileScreen.tsx`, `PathHome.tsx`, `ReviewScreen.tsx`, `LessonDialogue.tsx`, `SessionRunner.tsx`, `SentenceBuilderScreen.tsx`, `ToneLabScreen.tsx`.
- Nội dung · `packages/content/src/data/app-pages.json`.
- Kiểm thử và ảnh · `LearnerSpotlight.test.tsx`, `LearnerGuideRoute.test.tsx`, `page-tours.spec.ts`, `page-tour-shots.spec.ts`, `learner-guide.spec.ts`, `welcome.spec.ts`, `luong-moi.spec.ts`, `intro.spec.ts`, `safe-area.spec.ts`, `thi-dua.spec.ts`, `welcome-state.ts`, `apps/mobile/scripts/web-shots.mjs`.

## Kiểm tra và bàn giao

- Rà tĩnh các đích, route và cấu trúc nội dung. Cả hai ngôn ngữ có cùng số khóa, 54 mục tra cứu gốc có nhiều dòng.
- Chưa chạy build, unit test, kiểm tra ranh giới, size-limit, Playwright hay chụp PNG theo chế độ chỉ đọc/sửa. Cần đo gói đầu, chunk hướng dẫn và các nhóm màn sau khi build.
- Ca chụp dùng `CUTIT_TOUR_SHOTS=1` và spec `page-tour-shots.spec.ts` trên project `pixel-7`. Spec lưu từng bước có mặt ở trạng thái thử vào `docs/anh-duyet/2026-12-30/chieu-sang/`, cùng ba tour desktop 1280 px.

## Bổ sung lối vào trên màn Học

- `Home.tsx`, `global.css` và từ điển shell thêm liên kết tròn `?` 44 × 44 px, có nhãn Việt–Anh và mở `/huong-dan`. Hàng tiêu đề chừa ô riêng cho vòng mục tiêu trong `#path-head-slot` ngay từ lần vẽ đầu.
- `LearnerSpotlight.tsx` và `app-pages.json` thêm một bước rọi nút `?` trước bước mở bài. Dòng mới được nối cuối giá trị `tourHome` để các bản nội dung đã phát hành giữ đúng thứ tự đối chiếu và dùng chữ dự phòng cho bước mới.
- `PathHome.tsx`, `path.css` và từ điển lộ trình thêm liên kết `/bat-dau` trong thẻ bài đầu, ngay dưới nút bắt đầu. Liên kết ẩn khi đã có tiến độ, đã xếp lớp hoặc đang làm dở bài hiện tại. Hàng bản đồ giãn theo chiều cao thẻ.
- Bổ sung ca đơn vị trong `Home.test.tsx` và `PathHome.test.tsx`. Ca e2e trong `home-checkpoint.spec.ts` kiểm tra nhãn, đường dẫn, điều kiện ẩn, vùng chạm và bố cục ở 320 và 360 px. Các ca tour kiểm tra thêm đích mới và cập nhật tổng số lên tám bước.
- Rà tĩnh đường dẫn, bố cục và nội dung tour. Chưa chạy build, kiểm thử, chụp ảnh hay đo dung lượng theo yêu cầu của phiên. Các trần dung lượng giữ nguyên.

## Người giao kiểm lại (30/12)
- Build đạt; unit test host-shell 532/532; e2e host-shell (tắt chat) 579 đạt, 5 đỏ: nhóm chat đỏ do bản dựng tắt chat (bật `VITE_CHAT_ENABLED=true` thì xanh), còn lại là test cũ theo số bước mới, đã sửa và chạy lại.
- Ảnh duyệt: `docs/anh-duyet/2026-12-30/chieu-sang/` (3 tấm ghép).
- **Chưa đạt:** 4 trần dung lượng vượt (chờ chủ dự án duyệt nâng), chưa chạy lại toàn bộ e2e sau các lần sửa cuối, chưa làm app React Native, chưa thử máy thật.

- 30/12 (sau): chủ dự án nhắn "cứ tự duyệt" ⇒ nâng 4 trần: 73.4→73.8, 12.2→12.3, 15.2→15.3, 4.5→5 kB (đo khi bật mọi cờ phát hành), gộp `main`, chờ `verify` xanh rồi gộp PR 612.
