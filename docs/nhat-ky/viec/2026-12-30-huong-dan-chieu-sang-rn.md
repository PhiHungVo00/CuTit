# Hướng dẫn chiếu sáng trên app React Native (issue #599)

- **Ngày:** 30/12/2026
- **Nhánh / worktree:** `upbeat-carson-741e31` (không commit, không push, không gộp, không triển khai)
- **Mẫu tham chiếu:** `apps/host-shell/src/shell/LearnerSpotlight.tsx`, `learner-spotlight.css`, `pageTourId.ts`, `welcomeFlag.ts`, `tourGeometry.ts`, `apps/host-shell/src/screens/ho-so/LearnerGuideRoute.tsx`, `packages/content/src/data/app-pages.json` (PR #612 đã có trong cây)

## Việc đã làm

1. **Mở rộng bộ máy chiếu sáng dùng chung (không tạo bộ máy thứ hai):**
   - `apps/mobile/src/shell/pageTourId.ts`: ánh xạ 10 route màn con (`luyen-tap-chung`, `hoi-thoai`, `ban-be`, `ho-so`, `on-tap`, `phat-am`, `ghep-cau`, `xung-ho`, `nhap-vai`, `bai-hoc`), bỏ query/hash; loại trừ cuộc gọi, kiểm tra, đăng nhập, làm quen, tin nhắn, pháp lý.
   - `apps/mobile/src/shell/tourFlags.ts`: cờ AsyncStorage theo từng tour (`hoc` giữ khóa cũ `cutit_rn_tour_seen`, màn khác dùng `cutit_rn_tour_<id>`); lỗi đọc bộ nhớ thì coi như đã xem.
   - `apps/mobile/src/shell/tourTargets.ts`: mở rộng `TourTargetId` cho mọi đích trên app; thêm `spotlightBox`, `placeTourTip` khớp `tourGeometry.ts` (giữ overload `{ top, bottom }`), đăng ký/cuộn `ScrollView` (`useTourScroll`, `setTourTargetScroller`, `setTourTargetRevealer`, `revealTourTarget`, `restoreTourScrolls`), và `setActiveTourDismiss` / `dismissActiveTour` cho nút Back Android.
   - `apps/mobile/src/shell/tourConfig.ts`: `useTour(id)` đọc chữ từng bước trực tiếp từ `page-guide` (`packages/content/src/data/app-pages.json`) qua `useAppPageText` (không chép thành bản thứ hai); màn Học 8 bước giữ đúng thứ tự web (5 tab → bản đồ → nút "?" → bài đang mở, kèm 2 nút `Mở bài này` và `Xem sổ tay`).
   - `apps/mobile/src/shell/WelcomeIntro.tsx`: nâng cấp `TourOverlay` thành bộ máy chung, xuất thêm `HomeTour` và `PageTour`.
     - Nền đen 80% (`#000000`, `fillOpacity={0.8}`), bo góc lỗ sáng 12, viền vàng `#ffdf86` 3px + viền ngoài `#352704` 2px (khớp `learner-spotlight.css`).
     - Không bao giờ phủ tối khi chưa đo được đích thật trên màn (trả về lớp rỗng không chắn chạm).
     - Chỉ ghi cờ đã xem khi thực sự đo được đích và mở hướng dẫn.
     - Tự cuộn tới đích ngoài màn hình, chờ ổn định rồi đo lại; khôi phục vị trí cuộn khi đóng.
     - Bỏ qua bước thiếu đích và đếm đúng số bước hiện có; hỗ trợ `Bỏ qua` / `Quay lại` / `Tiếp` / `Xong`.
     - Tôn trọng `useReduceMotion()`; đóng bằng nút Back Android (`BackHandler` + `dismissActiveTour()`).
     - Đóng ngay khi rời màn hoặc bị `paused`.
   - `apps/mobile/src/shell/useHomeIntro.ts`: người học cũ (đã có tiến độ hoặc đã qua màn chào ở bản trước mà chưa có cờ `cutit_rn_tour_seen === '1'`) vẫn thấy hướng dẫn màn Học đúng một lần; đóng tour khi rời màn Học. Giữ cờ `bubble` tương thích ngược để người cũ sau tour nhận `reminder`.

2. **Màn Học (nút "?" và dòng xếp lớp):**
   - `apps/mobile/src/i18n/messages.ts`: thêm khóa `homeGuide` (`Hướng dẫn sử dụng` / `User guide`) vào `shellMessages`.
   - `apps/mobile/src/screens/HomeScreen.tsx`: thêm nút `?` (`testID="home-guide"`, `tourTarget('home-guide')`) ở đầu màn mở `/huong-dan`; gắn `home-map` và `home-lesson`; đăng ký `ScrollView` + `revealer` cho `home-lesson`; thêm dòng làm bài xếp lớp (`tpf('firstPlacement')` → `/bat-dau`) dưới nút bài đầu khi là người mới chưa có tiến độ/bản nháp/onboarding.

3. **Gắn đích cho 10 màn tour:**
   - `apps/mobile/src/practice/PracticeScreen.tsx`: `practice-review`, `phat-am`, `ghep-cau`.
   - `apps/mobile/src/chat/ChatScreen.tsx`: `chat-write`, `chat-suggestions`, `chat-tools`.
   - `apps/mobile/src/friends/FriendsScreen.tsx` (sửa tối thiểu): `friends-find`, `friends-inbox`. **Ghi chú:** app RN hiện chưa có nút `Thi đua` trên `FriendsScreen` (nằm trong Hồ sơ và Hướng dẫn) nên đích `friends-compete` được bộ máy tự bỏ qua, không thêm nút mới để tránh đụng PR #557/#561.
   - `apps/mobile/src/friends/FriendsPanel.tsx` (sửa tối thiểu: 1 import + 1 ref): `friends-invite`.
   - `apps/mobile/src/profile/ProfileScreen.tsx`: `profile-settings`, `profile-progress`.
   - `apps/mobile/src/lesson/ReviewScreen.tsx`: `review-intro`, `review-cards`, `review-mistakes`, `review-tones`.
   - `apps/mobile/src/more/ToneLabSubScreen.tsx`: `tone-pick`, `tone-listen`, `tone-record`.
   - `apps/mobile/src/more/SentenceSubScreen.tsx`: `sentence-prompt`, `sentence-words`, `sentence-build`.
   - `apps/mobile/src/more/HonorificSubScreen.tsx`: `honorific-people`, `honorific-example`, `honorific-table`.
   - `apps/mobile/src/more/RoleplaySubScreen.tsx`: `roleplay-intro`, `roleplay-start` (ở tình huống đầu tiên).
   - `apps/mobile/src/lesson/SessionRunner.tsx`: `lesson-progress`, `lesson-activity` chỉ gắn khi `!review && ranked?.kind === 'lesson' && !tourStarted && state.pos === 0 && Boolean(item) && !autoSkip` (trước khi trả lời câu đầu).

4. **Nối vào `App.tsx` (sửa tối thiểu):**
   - Dùng `HomeTour`, `PageTour`, `pageTourId`, `dismissActiveTour`.
   - Hỗ trợ `?screenTour=1` cho cả tab và màn con (bóc `screenTour` khỏi query trước khi khớp route để không làm hỏng `/on-tap` hay `moreRoutes`).
   - Tạm dừng / không tự mở trong cuộc gọi, kiểm tra vượt cấp, đăng nhập, làm quen, chụp ảnh học từ, cuộc gọi đến, thông báo tài khoản.
   - Nút Back Android ưu tiên đóng tour đang mở qua `dismissActiveTour()`.

5. **Trang Hướng dẫn (`apps/mobile/src/more/HelpPages.tsx`):**
   - Thêm danh sách **Xem lại trên màn** (`t('tourList')`) gồm đủ 11 mục như web (`LearnerGuideRoute.tsx`), nhấn vào mở `/?learnerTour=1` hoặc `<route>?screenTour=1`; tách khỏi phần tra cứu phía dưới và bỏ nút `guide-tour` trùng lặp ở cuối trang.

6. **Kiểm thử Jest:**
   - Sửa `apps/mobile/__tests__/homeIntro.test.tsx`: cập nhật ca người học cũ theo hành vi mới (thấy tour màn Học một lần, sau đó không hiện lại), giữ nguyên mọi kiểm tra khác.
   - Thêm `apps/mobile/__tests__/learnerSpotlight.test.tsx`: kiểm `pageTourId`, `tourFlags` (khóa cũ/mới + lỗi bộ nhớ), `spotlightBox` & `placeTourTip`, `TourOverlay` (không phủ tối khi thiếu đích, bỏ qua đích thiếu/kích thước 0, đếm đúng, Tiếp/Quay lại/Bỏ qua, ghi cờ khi thực sự mở, cuộn & khôi phục cuộn, Back Android, paused), `HomeTour` 8 bước đúng thứ tự & đọc từ `app-pages.json` + hành động bài học, `PageTour` mở một lần & xem lại (`replay`), và `GuidePage` danh sách "Xem lại trên màn".

## Tệp KHÔNG đụng (tránh xung đột)
- Không sửa `apps/mobile/src/friends/GroupInfoScreen.tsx`, `GroupSheet.tsx` (PR #606).
- Không sửa `apps/mobile/src/more/BlockedUsersPage.tsx` (PR #611).

## Đã kiểm / chưa kiểm
- **Đã kiểm:** đọc đối chiếu trực tiếp mã nguồn web (PR #612), `app-pages.json`, `useAppPageText.ts`, `homeIntro.test.tsx`, `LearnerSpotlight.test.tsx`, `tourGeometry.test.ts` và toàn bộ các màn app RN liên quan; kiểm soát lại bằng mắt import, kiểu TypeScript, rules of hooks và đường dẫn.
- **Chưa kiểm (do môi trường giao việc không cho chạy lệnh build/test/cài đặt/git/MCP):**
  - Chưa chạy `pnpm --filter vn.edu.uit.becutit.rn typecheck` (`tsc --noEmit`).
  - Chưa chạy `pnpm --filter vn.edu.uit.becutit.rn test` (`jest`).
  - Chưa chạy app trên Android/iOS thực tế và chưa chụp ảnh đối chiếu với `docs/anh-duyet/2026-12-30/chieu-sang/*.png`.
  - Chưa xem trực tiếp các tệp ảnh `.png` mẫu trong `docs/anh-duyet/2026-12-30/chieu-sang/` (không được phép liệt kê thư mục bằng lệnh shell).
  - Người giao cần chạy typecheck, jest và kiểm trực quan trên thiết bị/máy ảo, gửi lại lỗi nếu có.

## Sửa sau rà code (PR tiếp theo PR 618)

- Đổi bước hoặc xoay máy thì xét lại mọi đích; đo lại đều đặn khi màn tải chậm hoặc bố cục xê dịch.
- Nút Back Android không còn kết thúc hướng dẫn chưa hiện.
- Tạm ẩn rồi hiện lại giữ nguyên bước; màn Chat tự cuộn tới câu gợi ý; tính đúng vị trí khi có dải thông báo phía trên.
- Sửa lại ghi chú phía trên: đích `friends-compete` đã gắn vào nút Thi đua; mã đã được commit và gộp.
- Đã kiểm: `tsc` (không lỗi ngoài tệp test), jest mobile 756 đạt, 5 bỏ qua. Chưa thử trên máy thật.
- Tệp đã sửa: `apps/mobile/App.tsx`, `src/chat/ChatScreen.tsx`, `src/shell/WelcomeIntro.tsx`, `src/shell/tourTargets.ts`.
