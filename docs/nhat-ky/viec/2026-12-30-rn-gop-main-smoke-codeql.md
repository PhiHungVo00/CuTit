# 30/12/2026 — Gộp main vào nhánh RN, xử lý 429 smoke fixture và Math.random (CodeQL)

- **Nhánh:** `claude/project-thread-3b1b7e` (merge dở dang từ `origin/main` `a008fed5`, mốc `merge-base` `debb4b11`).
- **Không commit / không push** theo yêu cầu.

## Đã thực hiện

### 1. Giải 4 xung đột khi merge `origin/main`
Cả 4 tệp trên `origin/main` đều là tập cha (giữ nguyên hành vi web/máy chủ mới của `main` và không làm mất phần `apps/mobile` đang gọi). Đã lấy theo `origin/main` và `git add`:
- `apps/mfe-social/src/client/types.ts`: giữ `SentFriendRequest`, `respondFriendRequest` trả `string | undefined`, thêm `cancelFriendRequest`, `personPhoto`, `listFriendSuggestions`, `inviteSuggestion`, `dismissSuggestion`, `setSuggestible`, `setDisplayName`, `myInvite`.
- `packages/api-client/src/social/rest.ts`: giữ `FriendInviteResponseSchema`, `acceptFriendRequest` trả `FriendQuestSchema`, thêm `cancelFriendRequest`, `createInvite`.
- `packages/api-client/test/social-rest.test.mjs`: cập nhật test cho `sendFriendRequest` (có `requestId`) và `acceptFriendRequest` (trả `quest`).
- `packages/contracts/src/api/friendSuggestions.ts`: thêm trường tùy chọn `mutualNames` (tối đa 2 tên).

Đối chiếu `apps/mobile`:
- `FriendDiscovery.tsx` chỉ cần kiểu `FriendSuggestion` (tương thích vì `mutualNames` là tùy chọn) và bỏ qua giá trị trả về của `acceptFriendRequest`.
- `SocialRoutes.tsx` destructuring `{ status }` từ `sendFriendRequest` (tương thích với `requestId?`).
- Không cần sửa thêm code ở `apps/mobile` cho 4 hợp đồng này.

### 2. Bài smoke `53-chat-nhom` (HTTP 429) từ `origin/dot/rn-umbrella-verified-20261229`
- **Kiểm tra nguyên nhân:**
  - `apps/gateway/src/app.ts` dòng 555: scope `/v1/auth` giới hạn `AUTH_RATE_LIMIT_PER_MINUTE` (mặc định `10`/phút theo IP; toàn bộ user thử trong smoke dùng chung loopback `127.0.0.1`).
  - `apps/gateway/src/app.ts` dòng 615: scope `/v1` giới hạn `RATE_LIMIT_PER_MINUTE` (mặc định `60`/phút theo `principal.id`). Các route chat (`chatSocial`, `chatGroups`…) có trần riêng `CHAT_RATE_LIMIT_PER_MINUTE = 600`, nhưng `/v1/friends`, `/v1/friends/requests`, `/v1/friends/profile`, `/v1/me/age`, `/v1/diligence/*`… dùng chung trần 60/phút. Khi smoke chạy hàng chục màn trên cùng một tài khoản thử trước bước `51-hop-thu` / `52-chat-ban-be` / `53-chat-nhom`, có thể chạm HTTP 429.
- **Đối chiếu nhánh `dot/rn-umbrella-verified-20261229`:** `apps/mobile/scripts/emulator-smoke.mjs` không có khác biệt với `HEAD`; phần xử lý nằm ở commit `6a42a017` (và `04f54e56`) trong **`apps/mobile/scripts/smoke-gateway.mjs`**.
- **Đã lấy đúng phần đó vào `apps/mobile/scripts/smoke-gateway.mjs`:**
  - Chỉ đặt `AUTH_RATE_LIMIT_PER_MINUTE: '100'` và `RATE_LIMIT_PER_MINUTE: '240'` trong env cô lập của fixture loopback PGlite RAM.
  - Thêm log cố định `SMOKE_SOCIAL <route> result <status>` (bỏ query, không in URL/ID/body/token).
  - **Không** sửa mặc định hay giới hạn của Gateway, **không** nới điều kiện đạt, **không** tắt kiểm nào.

### 3. CodeQL `Math.random` trong `useConversation.ts` và `RoleplaySubScreen.tsx`
- Đã kiểm: `apps/mobile/package.json` chưa có `react-native-get-random-values` / polyfill CSPRNG; Hermes mặc định không có `globalThis.crypto.subtle` hay `getRandomValues`. Không thêm phụ thuộc npm mới để giữ nguyên `npm ci`.
- **Đã thêm tối thiểu một hàm dùng chung** `apps/mobile/src/crypto/secureUuid.ts`:
  1. `globalThis.crypto.randomUUID()` (Node/Jest/runtime có Web Crypto).
  2. `globalThis.crypto.getRandomValues()` định dạng RFC 4122 v4.
  3. `NativeModules.CuTitSecureStorage.randomUuid()` (phương thức đồng bộ trả UUID v4 từ CSPRNG của hệ điều hành).
  4. Nếu không có nguồn nào hợp lệ thì **ném lỗi** (`Secure random UUID generator is unavailable`), tuyệt đối không fallback `Math.random()`.
- Native:
  - Android: `apps/mobile/android/app/src/main/java/vn/edu/uit/becutit/rn/auth/SecureStoragePackage.kt` thêm `@ReactMethod(isBlockingSynchronousMethod = true) fun randomUuid(): String = java.util.UUID.randomUUID().toString()`.
  - iOS: `apps/mobile/ios/BeCuTit/CuTitPlayback.m` thêm `RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(randomUuid)` dùng `[NSUUID UUID].UUIDString.lowercaseString` (chưa biên dịch thử iOS vì máy chạy Windows).
- Nơi gọi: thay `Math.random()` trong `apps/mobile/src/chat/useConversation.ts` (`newConversation`) và `apps/mobile/src/more/RoleplaySubScreen.tsx` (xóa `makeUuid`, gọi `secureUuid()`).
- Test: `apps/mobile/__tests__/secureUuid.test.ts` (5 ca: `randomUUID`, `getRandomValues`, native fallback kiểu Hermes, ném lỗi khi thiếu CSPRNG và không gọi `Math.random`, từ chối chuỗi native sai định dạng).

## Kết quả kiểm tra

- **Monorepo** (`corepack pnpm install --frozen-lockfile` + `turbo run build` + test + ranh giới):
  - Lưu ý môi trường: lượt `corepack pnpm build` đầu bị dính cache `turbo` dùng chung từ worktree khác (`reverent-wu-f5efa9`, entry `4c810b572557ddb7` của `@vietlearning/content` có `dist/.tsbuildinfo` cũ làm thiếu khóa mới của `page-guide` trong `dist/data/app-pages.json`). Đã xóa `dist` của `content`, `contracts`, `prompts` và chạy lại với `--cache-dir` riêng trong thư mục scratch (không đụng cache chung).
  - `turbo run build`: **22/22** gói đạt.
  - `@vietlearning/api-client test`: **202/202** đạt.
  - `@vietlearning/contracts test`: **110/110** đạt.
  - `@vietlearning/mfe-social test`: **18/18** tệp (**270/270** test) đạt.
  - `corepack pnpm lint:boundaries`: **0 vi phạm** (2028 modules, 6175 dependencies).
- **App React Native (`apps/mobile`)**:
  - `npm ci`: đạt (1121 packages).
  - `npx tsc --noEmit -p .`: đạt (exit 0).
  - `npx jest`: **61/61** bộ đạt (**714** passed, 5 skipped, 719 total). Lưu ý: lượt chạy song song đầu thất bại do đụng lúc xóa `packages/contracts/dist` và `secureUuid.test.ts` gọi `expect().toThrow()` làm Jest tự gọi `Math.random`; đã sửa assertion trong `secureUuid.test.ts` và chạy lại sạch.
  - `npx react-native bundle --platform android --dev false` (xuất ra thư mục scratch): Rspack 1.7.12 biên dịch thành công (`index.bundle` 3.52 MiB, 20.80s).
  - `gradlew.bat :app:compileDebugKotlin --no-daemon`: **BUILD SUCCESSFUL** (79 actionable tasks, 4m 15s, tự dừng daemon).
- **Chưa kiểm:**
  - Biên dịch iOS cho `CuTitPlayback.m` (đang trên Windows).
  - Chạy lại E2E máy ảo (`emulator-smoke.mjs`, gồm `53-chat-nhom`) với `smoke-gateway.mjs` mới.
  - Điện thoại thật.

## Web mới trên main mà app React Native chưa có

Rà `git log --first-parent debb4b11..a008fed5` (20 PR merge vào `origin/main` từ sau `merge-base`, đối chiếu với mã trong `apps/mobile/src/`). Chỉ liệt kê những thay đổi **nhìn thấy ở web học viên**, KHÔNG làm trong việc này:

1. **Màn chat Cu Tít kiểu app nhắn tin (#576 — từ đề #574):**
   - Web: `apps/mfe-conversation/src/chat/` (`ChatScreen.tsx`, `ChatHeader.tsx`, `Composer.tsx`, `HistorySheet.tsx`, `packages/ui/src/cu/cu-chat.css`) — một thanh đầu, vùng tin nhắn là vùng cuộn duy nhất, chip gợi ý trên ô nhập, ô nhập dính đáy, gom việc phụ (nhập vai, ảnh, học từ trong ảnh) vào nút `+`.
   - `apps/mobile`: chưa có bố cục mới này trong `src/chat/ChatScreen.tsx`.
2. **Hướng dẫn sử dụng đủ màn có tìm kiếm không dấu (#576 — từ đề #574):**
   - Web: `apps/host-shell/src/screens/ho-so/LearnerGuideRoute.tsx`, `learner-guide.css`, `packages/content/src/data/app-pages.json` — thay 5 mục tóm tắt thành 7 nhóm mở/đóng (51 mục thường + 1 mục nhiệm vụ bản xem trước), tìm tiếng Việt không dấu, từng mục có các bước + nút mở đúng màn, sửa được song ngữ vi/en từ quản trị qua `page-guide`.
   - `apps/mobile`: `src/i18n/help.ts` vẫn giữ bản `guideMessages` 5 mục cũ từ trước #576.
3. **Bạn bè kiểu mới (#575 — gồm bạn bè kiểu mới, gợi ý kết bạn, nhắn tin bạn chưa đặt tên):**
   - Web: `apps/mfe-learner/src/friends/` (`FriendsPanel.tsx`, `FriendDetail.tsx`, `InviteCard.tsx`, `ChatSetup.tsx`), `apps/mfe-social/src/friends/` (`Discovery.tsx`, `FindFriend.tsx`, `Invite.tsx`) — bố cục tab Bạn bè mới (2 nút Thêm bạn / Tin nhắn, lời mời kèm tên bạn chung `mutualNames` & ảnh `personPhoto`, chấp nhận xong có nút Nhắn tin ngay, danh sách bạn quá 5 người có "Xem tất cả" & lọc tên, menu `⋯` chứa mục tiêu tuần & hủy kết bạn, thẻ gợi ý lướt ngang + nút Hủy lời mời vừa gửi `cancelFriendRequest`, mã mời `createInvite` / `myInvite`, ô tìm gộp handle + mã mời, trạng thái chưa có bạn).
   - `apps/mobile`: đã có `FriendDiscovery.tsx` bản gợi ý cơ bản và `ChatSetup`, nhưng **chưa có** `mutualNames`, ảnh người mời/gợi ý (`personPhoto`), nút hủy lời mời đã gửi (`cancelFriendRequest`), `myInvite`/`createInvite`, lọc/thu gọn danh sách bạn và bố cục thẻ ngang kiểu mới.
4. **Lời nhắc đổi ảnh / đổi tên từ quản trị (#575):**
   - Web: `apps/mfe-learner/src/profile/ProfileNotices.tsx`, `ProfileScreen.tsx`, `AvatarEditor.tsx`, `apps/host-shell/src/shell/FeedbackDot.tsx`, `apps/mfe-learner/src/feedback/useFeedbackUnread.ts` — thẻ nhắc đổi ảnh/tên trong Hồ sơ, nút "Để sau", chấm báo ở tab Hồ sơ đi kèm số `unread-count` (`profile`).
   - `apps/mobile`: chưa có `profileNotices` / thẻ nhắc / chấm báo tương ứng.
5. **Gộp tiến độ đăng nhập không làm tụt số bài / cộng XP hai lần (#541):**
   - Web: `apps/mfe-learner/src/account/flows.ts`, `packages/state/src/sync.ts`, `packages/state/src/sync/types.ts`.
   - `apps/mobile`: dùng `src/sync/syncEngine.ts` riêng (không dùng `packages/state/src/sync.ts`) — cần đối chiếu lại logic gộp `progress.set` / `xp.add` xem đã tương đương #541 chưa.
6. **Cách ly lịch sử chat và ngữ cảnh AI theo đúng tài khoản (#560 — P0 Web):**
   - Web: `apps/mfe-conversation/src/chat/chatOwnerScope.ts`, `useChatOwnerScope.ts`, `persistence.ts`, `packages/state/src/chatHistory/store.ts`, `packages/api-client/src/index.ts`.
   - `apps/mobile`: có cơ chế riêng ở `src/chat/useConversation.ts` / `historyStore.ts` — cần rà đối chiếu lại để chắc chắn không lệch hành vi so với #560 (không kết luận thiếu hoàn toàn vì chưa rà từng ca).
7. **Đồng bộ câu chữ quyền tải dữ liệu (#543):**
   - Web: `packages/content/src/data/app-pages.json` (câu chữ `page-privacy` / `page-terms` / xuất dữ liệu).
   - `apps/mobile`: `src/more/helpContent.ts` vẫn giữ bản chép cứng ngày `25/12/2026`, cần đồng bộ theo `app-pages.json`.

Các PR còn lại trong `debb4b11..a008fed5` không thêm tính năng học viên mới (CI/kiểm phủ #577, quản trị #549/#566/#567/#572/#582, TTS/bảo mật test #562/#563/#564, dependabot #568, tài liệu/quy tắc #556/#558/#570/#579/#581).

### 4. Tách phần xóa tài khoản riêng cho RN để gói web đạt lại ngân sách CI (`67.3 kB`)
- **Nguyên nhân:** mục `Dự án 4 Mở Tin nhắn lần đầu: gồm cả import tĩnh (lazy)` trong `apps/host-shell/.size-limit.cjs` (trần `67.3 kB`; `origin/main` đo `67.2 kB`) bị vượt **516 B** (`67.82 kB`, riêng `session-*.js` `4658 B`) trên các job `E2E bật cờ` do các bổ sung cho RN trong `packages/api-client/src/session.ts` và `session/types.ts` (`onConfirmedOwnerDeletion`, `hasStoredOwner`, `deletingOwner`, `finishDeleted`, `account_deleted_local_cleanup`, `localCleanupPending`, kiểm tra `expectedOwner` và thân/lỗi `DELETE /v1/me`).
- **Cách xử lý (không nâng ngân sách, không đổi hành vi web so với `origin/main`, không nhân bản lõi phiên):**
  - Chuyển lõi `session.ts` gốc (`origin/main`) vào `packages/api-client/src/session/core.ts` kèm móc vị trí `bindNative` (tham số vị trí để terser rút gọn, không để lại tên khóa trong gói web), và chuyển singleton vào `packages/api-client/src/session/singleton.ts` để `session.ts` giữ đúng 6 export gốc (Vite không tree-shake export của chunk được `import()` động).
  - Giữ `packages/api-client/src/session/types.ts` đúng như `origin/main`; tách toàn bộ logic xóa xác nhận của RN sang subpath mới `packages/api-client/src/sessionNative.ts` (export `@vietlearning/api-client/session-native` trong `packages/api-client/package.json`). `getNativeAuthSession()` đăng ký vào cùng singleton để `diligence`, `verifiedXp`, `feedback` trên RN dùng chung phiên.
  - Cập nhật `apps/mobile/src/auth/session.ts`, `apps/mobile/src/auth/ownerDeletionCleanup.ts`, `apps/mobile/__tests__/ownerDeletionCleanup.test.ts`, `apps/mobile/tsconfig.json`, và `packages/api-client/test/session-deletion.test.mjs` (ca `no-hook Web` gọi trực tiếp `createAuthSession` từ `../dist/session.js`).
  - *Lưu ý để chủ dự án cân nhắc sau:* nhánh RN có kèm 3 gia cố trong `deleteAccount` (chỉ coi `401 account_deleted` là đã xóa, từ chối `{}`/`{deleted:false}`, chặn đổi chủ phiên giữa lúc `DELETE /v1/me` đang bay). Đã tách nguyên sang `sessionNative.ts` để web giữ đúng hành vi `origin/main` và nằm dưới trần `67.3 kB`; nếu muốn đưa lên web thì mở PR riêng.
- **Kiểm tra sau sửa:**
  - `size-limit` bật cờ như CI (`VITE_CHAT_ENABLED`, `VITE_DILIGENCE_ENABLED`, `VITE_FRIEND_CHALLENGES_ENABLED`, `VITE_PRIVATE_EVENTS_ENABLED`, `VITE_PRIVATE_EVENT_SHARING_ENABLED`, `VITE_SENTRY_DSN`): trước `67.82 kB` (vượt `516 B`) → `origin/main` `67.2 kB` → sau sửa: `nhiem-vu` (`VITE_DAILY_QUEST_PREVIEW=true`) **`67.24 kB`** (`67238 B`, dư `62 B`, `session-*.js` `4065 B`), `chuoi-cung-ban` **`67.23 kB`** — đạt toàn bộ trần.
  - `@vietlearning/api-client test`: **202/202** đạt (gồm `session-deletion.test.mjs`).
  - `corepack pnpm build`: **22/22** đạt (lưu ý `turbo` dùng chung cache worktree cho một số gói không đổi).
  - `corepack pnpm lint:boundaries`: **0 vi phạm** (2032 modules, 6184 dependencies).
  - `apps/mobile`: `npx tsc --noEmit -p .` đạt; `npx jest` 60/61 bộ đạt ngay (713 passed), chạy lại riêng `loginMerge.test.tsx` (lúc đầu timeout `beforeEach` 5 s do chạy song song với build nặng) **10/10** đạt (tổng 61/61); `npx react-native bundle --platform android --dev false` (xuất ra thư mục scratch) đạt (`index.bundle` 3.53 MiB).
  - Không commit/push.
