# Sự kiện nhóm cho mọi nhóm chat

Chủ dự án chốt 23/12/2026: sự kiện mở cho **mọi nhóm chat 2–20 người**, không chọn nhóm. Hạn trước 31/12/2026. Nhánh `claude/project-thread-1iioca`, PR #335.

## Quy tắc

1. Mỗi sự kiện chung cho toàn hệ thống. Mỗi người chơi một lượt, dù ở nhiều nhóm.
2. **Nhóm hợp lệ** với một sự kiện và một người: hội thoại `kind = 'group'`, đang có 2–20 thành viên (`left_at IS NULL`), người đó còn trong nhóm và `joined_at <= published_at`.
3. Người học thấy và chơi được sự kiện khi có ít nhất một nhóm hợp lệ, và vẫn qua các điều kiện cũ: đủ quyền chat, không có vai trò quản trị, không phải người soạn, chưa xem đáp án.
4. **Bảng điểm chỉ gồm người đang xem và những người có chung ít nhất một nhóm hợp lệ với họ.** Hai người đều phải hợp lệ trong chính nhóm chung đó. Không bao giờ lộ điểm, bí danh hay số lượng của người không chung nhóm. Lọc chặn hai chiều, rút lui và quyền như cũ. Hạng tính trong danh sách mà người xem thấy.
5. Bảng trả tối đa 100 dòng, luôn có dòng của người xem. Hạng tính trước khi cắt.
6. Rời nhóm, giải tán nhóm: người đó mất quyền xem những ai không còn chung nhóm. Giải tán không xóa sự kiện chung. Dữ liệu vẫn dọn 24 giờ sau khi kết thúc.
7. Giữ nguyên hai người duyệt, giới hạn thời gian, chấm điểm, không XP, `no-store`, nhật ký quản trị.

## Phần máy chủ (OpenCode)

- `packages/contracts/src/db/schema.ts`: `groupId` của `private_events` thành nullable; sự kiện mới lưu `NULL`. Không xóa cột.
- Migration kế tiếp số trống trên `main` và các PR mở (PR #334 đã giữ 0026, nên dùng `0027_su_kien_moi_nhom`), kèm snapshot và `_journal.json`: `DROP NOT NULL` và `CREATE OR REPLACE FUNCTION revoke_private_event_sharing()`. Giữ nguyên thân hàm **đang có hiệu lực** (kiểm mọi migration sau 0021), chỉ đổi điều kiện nhóm thành `e.group_id IS NULL OR e.group_id = target_group`, để rời nhóm vẫn thu quyền chia sẻ tên. Không sửa migration cũ.
- `published_seq` vẫn `NOT NULL` khi phát hành theo ràng buộc cũ: ghi `0`, không dùng để xét. Xét bằng `joined_at <= published_at`.
- `config.ts`, `.env.example`: bỏ `PRIVATE_EVENTS_GROUP_ID`. `pilotGroup` đổi thành `eventsEnabled(config): boolean`, giữ các điều kiện CHAT, ADMIN_API, MFA, JWT.
- `privateEvents.ts`: bỏ tham số `groupId`, `groupForWrite`, `roster`. Viết **một** mảnh SQL dùng chung cho "nhóm hợp lệ" và "chung nhóm hợp lệ"; `privateEventSharing.ts` dùng lại mảnh đó, không chép lại điều kiện. `advanceEvent` và `playEvent` vẫn khóa hàng sự kiện `FOR UPDATE`.
- Người có nhiều nhóm chung chỉ hiện **một** dòng: dùng `EXISTS`, không `JOIN` nhân dòng.
- `quan-ly.ts`: vẫn xóa sự kiện cũ có `group_id` của nhóm bị giải tán.
- Contract: `standings` tối đa 100 ở V1, V2, V3.
- Bỏ trạng thái "chưa đủ 2 người trong nhóm" khi soạn và phát hành.

## Test bắt buộc (viết trước, chạy cả PGlite và `TEST_DATABASE_URL`)

- A và B chung nhóm 1; B và C chung nhóm 2; A và C không chung: A thấy A, B; B thấy A, B, C; C thấy B, C. Kiểm ở V1, V2 và V3.
- A và B chung hai nhóm: một dòng.
- Người không có nhóm, nhóm 1 người, nhóm 21 người, hội thoại 1–1: không thấy và không chơi được.
- Chung nhóm nhưng một người vào nhóm đó sau khi phát hành: không thấy nhau qua nhóm đó, kể cả khi người ấy hợp lệ nhờ nhóm khác.
- Rời nhóm hoặc giải tán: mất quyền xem ngay và quyền chia sẻ tên bị thu.
- Chặn hai chiều, rút lui, xóa tài khoản, đã xem đáp án: như cũ.
- Hơn 100 người: có dòng người xem, hạng đúng.
- Migration nâng cấp từ 0025 khi đã có dữ liệu cũ.

Các ca cũ không được xóa nếu quy tắc còn đúng; chỉ đổi phần dựng dữ liệu.

## Phần giao diện (Codex, chỉ đổi chữ; vi và en)

| Chỗ | Mới |
|---|---|
| Quản trị, mô tả đầu trang | Soạn và duyệt thử thách, sau đó phát hành cho mọi nhóm chat. |
| Quản trị, `intro` | Gửi tới mọi nhóm chat có 2–20 người. Người khác phải duyệt đề. Không cộng XP. Bảng điểm ẩn sau 24 giờ kể từ lúc kết thúc. |
| Quản trị, `list` | Lịch sự kiện |
| Quản trị, `publish` | Phát hành cho mọi nhóm |
| App học, `consent` | Tôi đồng ý chia sẻ điểm bằng bí danh với người cùng thi trong các nhóm chat của tôi. |

Tìm thêm chữ "nhóm đã chọn", "nhóm riêng", "nhóm thử" ở quản trị (cả hướng dẫn) và sửa cho khớp. Không đổi bố cục hay CSS.

## Xong khi

Test trên đạt, `pnpm build`, `pnpm lint:boundaries`, trần dung lượng không đổi, `docs/thiet-ke/SU-KIEN-NHOM-RIENG.md` viết lại theo quy tắc mới. Claude rà mã, thử lại trọn luồng và gửi ảnh. **Không gộp PR và không cập nhật máy chủ** khi chủ dự án chưa duyệt.
