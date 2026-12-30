# Đợt 3b — Soạn và phát hành xưng hô, phương ngữ và trang app

- Phiên Codex `affectionate-cohen-8bca5f`, issue #390, PR nháp #392. Mở rộng luồng nội dung của commit `62006008`.
- Migration `0030_a6_a7_app_pages` mở rộng ràng buộc loại nội dung. `content:seed:learner` nạp dữ liệu gốc thành nháp và giữ các bản đã có. Gateway dùng chung API, phân quyền biên tập/duyệt, nhật ký và bản phát hành khóa học. App đọc ba mảng tùy chọn trong gói `shared`; snapshot cũ vẫn hợp lệ.

| Kind | Doc và nơi sử dụng |
| --- | --- |
| `honorific_pair` | `id`, `relation`, `category`, `relationName`, `speakerAge`, `listenerAge`, `speaker`, `listener`, `politeParticle`, `ageRelationText`, `contextLevelText`, `example`, `explanation`, `wisdom`; tùy chọn `relationNameEn`, `explanationEn`, `wisdomEn`, `listenerGender`, `speakerGender`. Gói `honorificPairs` cập nhật Tra cứu xưng hô, chọn cặp trong Interpreter và Luyện tập tự do. Mục mới dùng tiền tố `hp-`. |
| `dialect_entry` | `id`, `north`, `central`, `south`, `meaning`. Gói `dialectEntries` cập nhật Tra cứu phương ngữ, thẻ từ theo chương, tra từ A7 và Luyện tập tự do. Mục mới dùng tiền tố `de-`. |
| `app_page` | `id` cố định trong `page-terms`, `page-privacy`, `page-guide`, `page-help`. Hai từ điển `vi`, `en` chứa các khóa chữ có sẵn của trang, có thể cập nhật một phần. Ví dụ, doc khi lưu điều khoản có `vi: { "termsTitle": "Điều khoản sử dụng" }` và `en: { "termsTitle": "Terms of use" }`. Biên tập từ mục đã nạp, gói `appPages`. |

`id` và `reviewed` do Gateway đặt. Duyệt bật `reviewed` và chỉ khi phát hành thì thay đổi mới đến app. Cặp và mục từ gộp theo mã với bản đóng gói. Bốn trang đọc chữ thuần Việt/Anh từ `packages/content/src/data/app-pages.json` khi thiếu nội dung phát hành, dữ liệu lỗi hoặc thiếu khóa. Chữ vốn ở `pagesI18n.ts`, `privacyI18n.ts`, `LearnerGuideRoute.tsx` và `HelpRoute.tsx`. Trang xóa tài khoản lấy chữ trực tiếp từ `deleteAccountI18n.ts`. Phiên bản đồng ý vẫn do cơ chế trong `packages/state` quản lý.

**Phạm vi còn lại.** Bỏ qua `apps/landing` theo yêu cầu. Bộ luật suy luận ngữ cảnh A6, chuyển từ trong giáo trình theo A7 và các mục được chấm điểm trong lộ trình/XP/Chuỗi cùng bạn dùng dữ liệu gốc. Đưa chúng sang bản phát hành cần ghim cùng phiên bản nội dung và đáp án giữa client, Gateway và lượt chấm đang chạy. Nguồn chữ của các hộp đồng ý và thao tác xóa tài khoản vẫn nằm trong app.

**Tích hợp admin.** `tsc` của admin báo thiếu nhãn cho ba kind trong `content/labels.ts`, kéo theo lỗi truy cập nhãn ở danh sách và trình sửa. Tại lúc đo, test mock đang được chỉnh song song cũng suy ra `items: never[]`. Phần admin cần nhãn song ngữ, trường nhập theo bảng trên và dùng chức năng sửa cho `app_page` thay cho nút tạo trang. Phiên này chỉ nối API và app người học.
