# App React Native: màn Bạn bè và Thêm bạn kiểu mới

Bản web và lý do: PR #555, `docs/nhat-ky/viec/2026-12-29-ban-be-kieu-moi.md` trên nhánh `claude/ban-be-kieu-moi-20261229`. Nhánh này nằm trên `claude/rn-ket-ban-20261229` (#539).

- Chuỗi chép nguyên văn từ web. `packages/contracts`, `packages/api-client` chép nguyên từ nhánh web, nên khi #555 vào main rồi trộn main vào nhánh app thì lấy bản của main.
- `FriendRow.tsx` thay `QuestCard.tsx`, `InviteCard.tsx` mới, `FriendDiscovery.tsx` có dải thẻ lướt ngang.
- Khác web: app chưa có thư viện chép vào bộ nhớ tạm, nên tên bạn bè của mình bôi đen được thay vì có nút Chép; gửi link luôn mở bảng chia sẻ của máy.

- [x] Viết màn và test (chờ CI)
- [ ] So ảnh với web, sửa theo góp ý của chủ dự án
