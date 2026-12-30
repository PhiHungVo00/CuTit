# Người đã chặn (#608) — 30/12/2026

Người làm: phiên Claude "Kiểm thử hết tính năng còn lại". Trước đó chặn xong không còn chỗ nào trên web để bỏ chặn.

## Đã làm
- `GET /v1/chat/blocks` (chỉ người mình chặn, mới nhất trước, tối đa 100): `contracts/api/blocks.ts`, `gateway/routes/blocks.ts`, `services/social/blocks.ts`.
- Web: Cài đặt › Quyền riêng tư › Người đã chặn (`mfe-learner/src/blocks/BlockedList.tsx`, nạp lười).
- App React Native: cùng đường dẫn (`mobile/src/more/BlockedUsersPage.tsx`).
- Không có phần quản trị: đây là quan hệ riêng giữa hai người học, quy tắc không mở thêm quyền xem dữ liệu riêng.

## Đã kiểm
- Gateway `blocks.test.mjs` 10/10; mfe-learner 278/278; Jest app 725 đạt, 5 bỏ qua (lần đầu chạy song song với máy bận có 4 ca quá hạn 5 giây, chạy lại 2 luồng thì đạt hết).
- e2e `ban-be-da-chan.spec.ts` trên Pixel 7 và 320px; `size-limit`, `lint:boundaries` đạt.

## Chưa kiểm
- Màn React Native trên máy ảo/máy thật (mới test bằng Jest, chưa có ảnh).
