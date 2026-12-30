# Hướng dẫn sử dụng trên Bé Cu Tít

- **Phiên thực hiện:** Codex, phần `/huong-dan` của issue #574 trong worktree `wt-y2/guide`.
- **Màn người học:** Thay 5 mục tóm tắt bằng 7 nhóm mở/đóng, với 51 mục thông thường và 1 mục nhiệm vụ khi bật bản xem trước. Tìm theo tên nhóm, tên mục và các bước, có thể gõ tiếng Việt không dấu. Mỗi mục có các bước và một lối mở. Luồng cần chọn bài, chặng hoặc bạn học bắt đầu từ màn chọn tương ứng.
- **Biên tập:** Nội dung vi/en nằm trong `page-guide`. Bản phát hành cũ hoặc chỉ sửa một phần dùng chữ đóng gói cho các mục còn thiếu. Biểu mẫu quản trị hiện các ô song ngữ, chữ mặc định để tham chiếu và quy ước mỗi bước một dòng. Hai từ điển có 85 khóa mỗi ngôn ngữ, trong giới hạn 100 khóa của gói nội dung.
- **Tệp:** `LearnerGuideRoute.tsx`, `learner-guide.css`, `useAppPageText.ts`, `app-pages.json`, contract `course/learner-content.ts` và export `course/index.ts`, biểu mẫu `ItemFields.tsx` và từ điển `apps/admin/src/i18n.tsx`. Cập nhật các test route, fallback, biên tập, phát hành và Playwright của màn.
- **Đã kiểm:** 18 ca Vitest host-shell, 22 ca Vitest admin, 1 ca lưu → duyệt → phát hành `app_page` bằng Gateway tiêm yêu cầu cục bộ, 4 ca content snapshot, TypeScript host-shell và admin, `git diff --check`.
- **Chưa kiểm:** Playwright, kiểm tra giao diện trực quan trên thiết bị và số đo ngân sách của bản đóng gói host-shell. Route vẫn khai báo bằng dynamic import hiện có trong `routes.tsx`. Các kết quả phát hành ở trên là test cục bộ.
