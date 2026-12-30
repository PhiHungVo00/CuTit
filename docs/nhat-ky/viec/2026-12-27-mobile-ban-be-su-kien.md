# Bổ sung thi đua từ vựng, Chuỗi cùng bạn, XP xác thực và sự kiện nhóm cho React Native

Ngày 27/12/2026 · Phiên Gemini Helium (High).

## Đã thực hiện

Dựng lại đúng mã nguồn, mã màu CSS (`packages/ui/src/cu/cu-base.css`, `cu-social.css`), chuỗi vi/en, công tắc tính năng và cổng tài khoản như web điện thoại:

1. **Từ điển vi/en (`apps/mobile/src/i18n/social.ts`)**: thêm nguyên văn các nhóm chuỗi `vocabularyQuizMessages`, `challengeMessages`, `diligenceMessages`, `verifiedXpMessages`, `privateEventsMessages`, `eventStandingsMessages`, `eventBoardMessages`.
2. **Công tắc tính năng (`apps/mobile/src/friends/featureFlags.ts`)**: `FriendActivityFlags`, mặc định `false` giống cờ Vite trên web và `DAILY_QUEST_PREVIEW` trên mobile; `isEventSharingEnabled` khớp `apps/mfe-learner/src/events/gate.ts`.
3. **Bộ câu hỏi 5 câu (`apps/mobile/src/friends/VocabularyQuiz.tsx`)**: chuyển từ `apps/mfe-learner/src/friends/VocabularyQuiz.tsx` và `.pref-choice` trong `cu-social.css` (quay lại, chọn đáp án, khóa nút tới khi chọn, nộp mảng đáp án).
4. **Thử thách từ vựng 1-1 (`apps/mobile/src/friends/ChallengePanel.tsx`)**: khớp `apps/mfe-learner/src/friends/ChallengePanel.tsx` (`GET/POST /v1/friend-challenges`, các trạng thái `incoming`, `outgoing`, `play`, `waiting`, `result`, `closed`, xác nhận rút lui, chọn bạn, định dạng hạn, kiểm tra lại qua GET khi `AppState` trở lại `active`, tự ẩn khi 401/403/404, báo lỗi `challenge_content_unavailable` / 429).
5. **Chuỗi cùng bạn (`apps/mobile/src/friends/DiligencePanel.tsx`)**: khớp `apps/mfe-learner/src/friends/DiligencePanel.tsx`, cổng chỉ tài khoản (`user.kind === 'account' && !session.blockedReason()`, không tạo khách, dùng `session.getAccountToken`), `GET /v1/diligence?list=1`, `POST /v1/diligence/pair`, `POST /v1/diligence/choice` (`policy: 'friends-together-v1'`), phân trang lời mời (`PAGE = 5`), menu dừng/xóa chuỗi, xử lý `diligence_pair_limit`, chi tiết cách tính & quyền riêng tư, giữ nút dừng khi `enabled={false}`. Avatar cặp dùng `AvatarCircle` (cỡ 36×36) do RN không có `URL.createObjectURL` cho blob.
6. **Chăm chỉ / XP đã xác minh (`apps/mobile/src/friends/VerifiedXpPanel.tsx`)**: khớp `apps/mfe-learner/src/friends/VerifiedXpPanel.tsx`, cổng chỉ tài khoản (`user.kind === 'account'`, không tạo khách, dùng `session.getAccountToken`), `GET /v1/diligence/xp`, `POST /v1/diligence/xp/choice` (`policy: 'verified-xp-v2'`), `POST /v1/diligence/xp/compare`, chuyển đổi XP/Chuỗi, xếp hạng (hòa cùng `#1`), vẫn cho ngừng chia sẻ khi cờ tắt hoặc khi lỗi tải bảng `compare`.
7. **Sự kiện nhóm riêng & bảng điểm (`apps/mobile/src/friends/PrivateEventsPanel.tsx`, `EventStandings.tsx`, `EventBoard.tsx`, `EventChibi.tsx`, `useEventSession.ts`)**:
   - Giao diện sổ tay giấy (`#fffcf2`, viền `#c4ccb7`, tiêu đề `#f8edce`, sticker `#f3eff8` xoay 7° kèm icon `cu-card-book-prop` từ `sprite.ts`, đường kẻ đứt 1px bằng SVG).
   - Đồng ý chia sẻ bí danh trước khi bấm Tham gia, thi một lượt qua `VocabularyQuiz`, rút khỏi sự kiện có bước xác nhận, lịch trình `dd/MM · HH:mm`, hẹn giờ mốc thời gian (`nextBoundary`) và làm mới 30 giây khi có bảng điểm.
   - Bảng điểm V1 (`EventStandings`, huy chương `#ffdf96` / `#f3eff8` / `#f9efe9`) và V3 (`EventBoard`, gọi `/board-v3`, fallback V1 chỉ khi Gateway trả 404, phiên `useEventSession` cố định vào tài khoản ban đầu, hết hạn theo `validForMs`).
   - Ghi chú: màn cài đặt quyền riêng tư bảng điểm (`EventPrivacy.tsx`) đã có sẵn ở `apps/mobile/src/more/EventPrivacyPage.tsx` nên giữ nguyên, không sửa ngoài phạm vi được phép.
8. **Gắn vào màn Bạn bè (`apps/mobile/src/friends/FriendActivities.tsx`, `FriendsPanel.tsx`, `FriendsScreen.tsx`, `index.ts`)**:
   - `FriendActivities` chỉ hiện khi `messagingEnabled` và cờ `privateEventsEnabled` / `friendChallengesEnabled` bật (thử thách cần `friends.length > 0`).
   - `ConnectedVerifiedXp` và `DiligencePanel` hiện khi `(diligenceEnabled && messagingEnabled)` hoặc `data.verifiedXpShared` / `data.diligenceShared` từ Gateway.
9. **Kiểm thử Jest (`apps/mobile/__tests__/friendsActivities.test.tsx`)**: 14 test bao phủ cờ tính năng, `VocabularyQuiz`, `ChallengePanel`, `PrivateEventsPanel` (gồm cả V3 fallback V1 khi 404), cổng tài khoản khách cho `DiligencePanel` & `VerifiedXpPanel`, `FriendsPanel` khi cờ tắt nhưng `verifiedXpShared`/`diligenceShared` bật, và `EventStandings` tiếng Anh.

## Kết quả kiểm tra

- `apps/mobile`: `npx tsc --noEmit -p .` → đạt (mã thoát 0).
- `apps/mobile`: `npx jest` → **14/14 bộ test đạt, 134/134 test đạt** (trong đó `__tests__/friendsActivities.test.tsx`: 14/14 đạt).
- **Chưa kiểm**: Gateway cục bộ cổng 4000 không chạy và `apps/gateway` chưa build / chưa có `node_modules` trong checkout này nên chưa chạy thử đầu cuối với Gateway thật; chưa chụp ảnh so sánh trên máy thật/emulator.

## Phạm vi tệp đã sửa

Chỉ sửa/thêm trong `apps/mobile/src/friends/`, `apps/mobile/src/i18n/social.ts`, `apps/mobile/__tests__/friendsActivities.test.tsx` và tệp nhật ký này. Không sửa `packages/` hay `apps/gateway`. Không `git commit`/`git push`.
