# Bài ghép tiếng: một khu chọn, tiếng ghép liền (#462)

- Chủ dự án chọn phương án B trong ảnh mẫu.
- Sửa: `packages/exercises/src/assemble/` (giao diện mới, `composeSyllable.ts` + test), `i18n.ts` (chú thích Chữ / Dấu thanh). Code do agy (Helium) viết, hết lượt trước khi báo cáo; Claude kiểm.
- Đã kiểm: build; test `exercises` 232/232, `mfe-path` 192/192; size không nhóm nào vượt trần; `lint:boundaries`; chụp app thật Pixel 7 và rộng 320px (không tràn ngang).
- Chưa kiểm: dấu thanh trên WebView điện thoại thật.
