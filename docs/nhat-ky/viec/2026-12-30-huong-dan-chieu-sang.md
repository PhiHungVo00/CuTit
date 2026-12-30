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
