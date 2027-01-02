# Quản trị xóa nội dung và vẽ nét mẫu

Ngày 02/01/2027 · phiên Codex · nhánh `quan-tri-xoa-va-net-mau` · issue #663.

## Đã làm

- Hợp đồng xóa nhận mã và băm của bản quản trị viên đã mở. Gateway kiểm quyền reviewer hoặc owner, khóa cùng thứ tự với phát hành và quay lại bản cũ, rồi mới kiểm lịch sử và ghi thay đổi cùng nhật ký. Bài chưa từng phát hành được bỏ khỏi mọi phiên bản của chương. Mục chưa từng phát hành bị chặn nếu bản đã duyệt, nháp, chờ duyệt hoặc bản bị từ chối có thể sửa tiếp còn dùng mục đó. Nội dung đóng gói được bảo vệ như nội dung đã phát hành.
- Chặn việc bỏ bài đã lưu bằng thao tác cập nhật chương hay nhập tệp. Giữ cách ngừng dùng bằng `inactive` hoặc `deprecated`. Form kho học liệu mở thao tác có xác nhận cho cả mục chưa duyệt và hiển thị lỗi tham chiếu nếu Gateway chặn.
- Lưu nét mẫu trong trường `traceGuide` của mục Chữ cái, dùng cùng lưới và đường chân chữ với bài tô. Form quản trị có vùng vẽ theo thứ tự đặt bút, bỏ nét cuối và nhập đường nét bằng bàn phím. Bài tô có thể tham chiếu mã chữ cái và các gói phát hành theo dõi build tối thiểu riêng cho nét mới. Bộ nét đóng gói và các tệp dữ liệu bài học giữ nguyên.
- Xem trước có nút chọn miền và đọc bản ghi đã duyệt đúng miền qua Gateway quản trị. Quy trình tải tệp lên và duyệt vẫn dùng công cụ có sẵn, không cần gọi dịch vụ tạo giọng.
- Phần mã ở `packages/contracts/src/course`, `packages/content/src/course`, `apps/gateway/src/routes/admin/content.ts`, `apps/gateway/src/services/content`, `apps/admin/src/content`, `packages/exercises/src` và kiểu dữ liệu dùng bởi React Native trong `apps/mobile/src/lesson/contentData.ts`.

## Kiểm tra và phạm vi còn lại

- Gateway PGlite đã kiểm quyền, bản cũ, mục đang được dùng, lịch sử phát hành, xóa đồng thời với phát hành và gói chứa nét mẫu kèm build tối thiểu. Hai nhóm kiểm tô và trình phát tiếng web có 33 ca đạt.
- File kiểm trình duyệt ở `apps/admin/e2e/admin.spec.ts`. Ảnh lưu ngoài repo tại `C:\Users\ADMIN\AppData\Local\Temp\claude\s\185620117096\scratchpad\anh-quan-tri\`.
- Công cụ dò phát hiện `feat/soan-bai-t14` đang thay đổi form bài tập và client quản trị. PR nháp #561, #565 chạm phần dựng bài React Native. Cần hỏi chủ dự án trước khi sửa các tệp trùng (AGENTS.md); chưa có câu hỏi nào được đăng lên issue hay PR. Nút xóa bài và bộ chọn nét mới trong form bài tập, cùng phần vẽ nét mới trên React Native, phụ thuộc các tệp này. Đồng bộ kiểu dữ liệu chưa bật tính năng cho bản app đang cài.
- Mọi kiểm thử dùng dữ liệu thử. Chưa chạy trên PostgreSQL thật, trên máy thật hay kho bài thật. Không có migration.

Tham chiếu kỹ thuật [khóa giao dịch PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html), [đường nét SVG](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/d), [máy chủ thử của Playwright](https://playwright.dev/docs/test-webserver).

## Rà của phiên điều phối (Claude), 02/01/2027

Codex hết credit trước khi báo cáo và commit. Phiên điều phối chạy lại kiểm, không sửa mã.

- Đạt: build, lint:boundaries, size-limit; test khi chạy riêng của exercises, mfe-conversation, mfe-social, mfe-learner, admin, contracts, content, mfe-path; ca xóa nội dung ở gateway.
- Gateway cả bộ: 1553 đạt, 3 trượt. Ca "runner E2E giữ cờ test" đạt khi chạy tệp chứa nó riêng. Hai ca sao lưu (Azure) không thuộc phần đổi, chưa tìm nguyên nhân trên máy này.
- Test trình duyệt `admin.spec.ts` (ca vẽ nét và soạn mọi dạng bài) đạt theo nhật ký lượt Codex.
- Ca e2e `intro.spec.ts` (học hết bài "a và o", pixel-7) đạt theo nhật ký lượt Codex.

Còn thiếu:
- Xem trước mọi bài tô trên quản trị hiện mảng đen: CSS bài tô cần lớp cha `.cu`, khung xem trước quản trị không có (main cũng vậy). Chưa sửa.
- Chưa có nút xóa bài học trên màn quản trị (máy chủ đã có đường xóa).
- Form bài tô chưa chọn được nét mới; test phải gắn qua API.
- App React Native chưa vẽ nét mới.
- Chưa thử riêng trên chương Dấu thanh và các chương Vần.

## Hoàn thiện phần quản trị (phiên agy CLI, Gemini Helium High), 02/01/2027

Phiên chỉ đọc và sửa tệp (không chạy lệnh; người giao việc sẽ tự chạy build/test/e2e).

### Đã sửa

1. **Nút “Xóa hẳn bài” và “Bỏ bài mới”:**
   - Thêm `deletionStatus` và `deleteLesson` (`DELETE /admin/v1/content/items/:unitId/lessons/:lessonId` kèm `baseHash`) vào `packages/api-client/src/admin.ts` và `apps/admin/src/content/api.ts` (tùy chọn trên kiểu `ContentApi` để giữ tương thích các mock test cũ).
   - Cập nhật `apps/admin/src/content/ItemEditor.tsx`: tính trạng thái `changed` bằng so sánh chuẩn hóa (`sameDoc`) thay vì cờ thủ công, thêm `ItemEditorContext` (`current`, `applyServerChange`) để khi xóa hẳn bài đã lưu thì cập nhật `saved` (`rev`/`hash` mới) mà vẫn giữ nguyên mọi thay đổi chưa lưu khác trong chương.
   - Cập nhật `apps/admin/src/content/UnitLessonPage.tsx` và `apps/admin/src/content/unitLessonCopy.ts`: thêm nút “Xóa hẳn bài” (`Delete lesson`) có hộp xác nhận `CaseDialog` chỉ hiện cho `reviewer`/`owner` với bài đã lưu; bài mới chưa lưu có nút “Bỏ bài mới” (`Remove draft lesson`) bỏ tại chỗ không gọi API; lỗi `409 bad_state` hiện thông báo dễ hiểu (bài đã phát hành/bài gốc => chỉ ngừng dùng). Đủ chuỗi `vi` và `en`.

2. **Chọn nét mẫu mới trong form bài tập:**
   - Cập nhật `apps/admin/src/content/ExerciseForm.tsx`: khi chọn dạng `trace`, nạp các mục `letter` có `traceGuide` hợp lệ (bỏ qua mục ngừng dùng) với giới hạn đồng thời 6 yêu cầu; ô chọn “Chữ hoặc dấu cần tô” chia hai nhóm (`Nét mẫu có sẵn` và `Nét mẫu mới (Chữ cái)`), lưu `exercise.glyph = mã mục` (vd. `l30`). Cập nhật `linkedContent` trả `{ kind: 'letter', id: ref.glyph }` cho `trace` theo mã chữ cái để danh sách bài tập hiện đúng mặt chữ kèm mã nhỏ.

3. **Sửa lỗi xem trước tô chữ hiện mảng đen và đồng bộ kiểu các dạng bài khác:**
   - Nguyên nhân gốc: `LessonPreview.tsx` không gắn lớp `.cu` và `apps/admin` chưa nạp `@vietlearning/ui/cu-base.css` + `@vietlearning/ui/cu-learn.css` (nên không có biến màu `--card`, `--line`, `--book-rim`, `--green`, `--btn`, `--btnt`, `--display`, `--r-panel` và `fill: none; stroke-linecap: round; stroke-linejoin: round;` từ `.cu svg`), đồng thời `apps/admin/src/styles.css` thiếu `@source` tới `packages/exercises/src` và `packages/ui/src` nên các lớp Tailwind trong `StoryExercise`, `SpeakExercise`, `ChoiceExercise`, `TeachCard`, `ContourChart` không được sinh; các lớp `.teach-*` / `.assemble*` nằm ở `apps/mfe-path/src/screens/lesson.css` (không import chéo MFE được theo `.dependency-cruiser.cjs`).
   - Đã sửa `apps/admin/src/content/LessonPreview.tsx` (import `cu-base.css` + `cu-learn.css` theo chunk lười, thêm lớp `cu` vào `.content-preview.cu`) và `apps/admin/src/styles.css` (thêm `@source '../../../packages/exercises/src';`, `@source '../../../packages/ui/src';`, ghi đè `min-height: 0; max-width: none; margin: 0;` cho `.content-preview.cu`, giữ `.thumb-bar` tĩnh và bổ sung các quy tắc `.teach-*` / `.assemble*` gói trong `.content-preview.cu`, không ảnh hưởng phần còn lại của trang quản trị).

4. **Test đơn vị và e2e:**
   - Mở rộng `apps/admin/src/content/UnitLessonPage.test.tsx`: phân quyền nút xóa theo vai trò, xác nhận/hủy xóa bài chưa phát hành + giữ thay đổi chưa lưu khác + gửi hash mới khi lưu tiếp, lỗi `409 bad_state` (`vi`/`en`), bỏ bài mới chưa lưu tại chỗ, và chọn nét `traceGuide` mới trong `ExerciseForm`.
   - Mở rộng `apps/admin/src/content/LessonPreview.test.tsx`: kiểm `.content-preview.cu` và tô nét mẫu mới từ mã chữ cái.
   - Mở rộng `apps/admin/e2e/admin.spec.ts`: chọn nét mới trực tiếp qua form (bỏ đoạn gắn qua API); thêm đủ 15 dạng bài và xem trước trên bài 2 `u0al2` (“ă và â”, giữ nguyên bài “a và o”), `u0bl1` (“Ngang, huyền, sắc”) và `u0dl1` (“an, ăn, ân”); kiểm CSS `fill: none` và `stroke !== 'none'` trên `.trace-ghost`; kiểm lỗi `409` khi xóa `u0al2`; kiểm “Bỏ bài mới” tại chỗ; tạo bài mới gắn nét mới từ form, lưu, tải lại xem trước rồi xóa bằng nút “Xóa hẳn bài”; chụp ảnh bằng `shot()` (`663-02`, `663-04`, `663-06`, `663-07`, `663-08`, `663-09`).

5. **Kiểm tra nút “Tạo âm thanh” (`POST /admin/v1/content/audio/synthesize`):**
   - Theo `apps/gateway/src/config.ts`, `apps/gateway/src/providers/tts.ts` và `apps/gateway/src/routes/admin/contentAudio.ts`, biến `CONTENT_TTS_PROVIDER` hỗ trợ `'none' | 'gemini' | 'same' | 'local'` (mặc định: `'gemini'` nếu có `GEMINI_API_KEY`, ngược lại `'none'` → trả `503 tts_disabled`).
   - Gateway **không** có provider TTS giả/mock trong dev. Để thử nút “Tạo âm thanh” cần bật `CONTENT_TTS_PROVIDER=local` kèm chạy tiến trình Python ngoài `tools/tts-local/server.py` (VieNeu-TTS v3 Turbo tại `TTS_BASE_URL`, mặc định `http://127.0.0.1:8765/v1`), hoặc `CONTENT_TTS_PROVIDER=gemini` kèm `GEMINI_API_KEY` (có hạn mức/phí). Vì vậy e2e không gọi nút “Tạo âm thanh”.

### Chưa kiểm / còn thiếu

- **Chưa chạy** `pnpm build`, `pnpm lint:boundaries`, `pnpm test`, hay `pnpm --filter @vietlearning/admin e2e` trong phiên này (giới hạn chỉ đọc/sửa tệp; chờ người giao việc chạy và gửi lại kết quả nếu có lỗi).
- **Chưa làm** phần React Native (`apps/mobile`) vẽ nét mẫu mới (theo giới hạn giao việc).
- **Không đụng** bài “a và o” (`u0al1`), `packages/content/src/data`, hay migration.
- Chưa commit/push/gộp.

## Kiểm sau lượt agy (phiên điều phối)

- build, lint:boundaries, size-limit đạt. Test admin 222 đạt; api-client 206; exercises 275; contracts 110. Playwright admin: 30 đạt, 1 bỏ qua.
- Ảnh xem trước bài tô đã hiện đúng nét.
- 3 ca gateway trượt ở lượt trước: 2 ca `backup-azure` trượt vì Windows không chạy được `pg_dump` giả của test (tệp này không đổi); ca cờ Chăm chỉ đạt khi chạy riêng.
- Bản cũ `codex-t14`: chỉ đọc; diff và tệp mới đã sao lưu ngoài repo.

## Thử toàn khóa (phiên điều phối, agy viết mã)

- `ma-tran-bai.spec.ts` (`E2E_MA_TRAN=1`): 91 bài × 15 dạng, thêm, đưa lên, xem trước, xóa, qua giao diện trên Gateway PGlite. u0d-u0g đạt ở lượt 1; u0a, u0b, u0c, u1, u2, u3 đạt ở lượt 2 (1017 ô, gồm cả bài tập có sẵn).
- `tao-am-thanh.spec.ts` (`E2E_TTS_LOCAL=1`): tạo âm thanh bằng VieNeu trên máy đủ 3 miền, duyệt, xem trước: đạt.
- Lỗi tìm được và đã sửa: xem trước bài có dạng xưng hô hoặc phương ngữ hỏng cả bài khi mục chưa nạp hoặc còn nháp trong kho quản trị (nay dùng bản đóng gói).
- Sau khi sửa: test admin 230 đạt; Playwright admin 30 đạt, 12 bỏ qua (hai tệp trên tự bỏ qua khi không đặt biến).
- Chưa làm: app React Native vẽ nét mới; `TraceExerciseView.tsx` đang do PR nháp #561 giữ.

## App React Native vẽ nét tô mới và nâng bản tối thiểu (phiên agy CLI, Gemini Helium High), 02/01/2027

Phiên chỉ đọc và sửa tệp (không chạy lệnh; không đụng `apps/admin`, bài “a và o”, `packages/content/src/data`, migration; chưa commit).

### Đã sửa

- **Dùng chung hàm giải mã nét tô giữa web và RN:**
  - Thêm `packages/exercises/src/trace/resolveTrace.ts` (`resolveTraceTarget(target, findLetter)`, chỉ import `strokes.json` nên RN dùng thẳng được không cần alias `@vietlearning/content`).
  - `packages/exercises/src/trace/traceModel.ts` gọi lại `resolveTraceTarget(target, findLetter)`.
  - `apps/mobile/src/lesson/TraceExerciseView.tsx` *(trùng PR nháp #561 — sửa tối thiểu 5 chỗ cục bộ)*: đổi từ đọc `strokes.json` sang `resolveTraceTarget(item.glyph, findLetter)` và dùng `label` cho nhãn trợ năng (`answer` vẫn giữ `item.glyph` như web). `buildExercise.ts` và `ExerciseViews.tsx` không cần sửa (kiểu `TraceGlyph` đã alias `TraceTarget`, `parseRefKey` giữ `l<số>`, `SessionRunner` gọi thẳng `TraceExerciseView`).
- **Số bản tối thiểu và lọc bài cho RN + web:**
  - `packages/contracts/src/course/minAppBuild.ts`: nâng `CUSTOM_TRACE_MIN_APP_BUILD` từ `1_001_000` lên `1_001_001` vì app 1.1.0 (`1001000`) đã phát hành khi chưa vẽ được nét mới.
  - `apps/mobile/src/lesson/contentData.ts`: nâng `RN_APP_BUILD` từ `1_000_060` lên `1_001_001` (RN lọc bài bằng hằng `RN_APP_BUILD` qua `setRuntimeAppBuild`, không dùng `getNativeAppBuild()` để bản debug `versionCode=1` không ẩn hết bài tô; **đính chính sau rà bảo mật:** bản RN 1.1.0 đã phát hành — tag `rn-v1.1.0` — parse bài `trace` bằng `z.enum(TRACE_GLYPHS)`, nên chỉ an toàn bỏ qua dạng bài có `type` lạ khi bị khóa build; do đó nét chữ mới phải dùng dạng riêng `{ type: 'traceLetter', letter: 'l<số>' }`, KHÔNG nhét `l<số>` vào `trace.glyph`).
  - `apps/host-shell/package.json`: nâng `version` từ `1.0.60` lên `1.1.1` để `VITE_APP_BUILD` lúc build production web (và `release-plan.mjs` trong `phat-hanh.yml` lấy `max(pkg, live+1)`) đạt `>= 1_001_001`, không bị ẩn bài có nét mới (dev web `runtimeBuild = 0` vốn luôn thấy).
- **Kiểm tra gói nội dung, bài ôn và kiểm tra vượt chương:**
  - `apps/mobile/src/content/release.ts` dùng `SharedPackSchema`, `UnitPackSchema`, `LessonSchema`, `UnitSchema`, `ExerciseRefSchema` từ `packages/contracts/src/course/*`; `LetterSchema` đã có `traceGuide`, và sau khi tách dạng `traceLetter` thì bản phát hành mới giữ nguyên nét mẫu mới đồng thời bản RN 1.1.0 (tag `rn-v1.1.0`) bỏ qua riêng bài `traceLetter` bị khóa build thay vì từ chối cả bản nội dung.
  - `TestOutScreen.tsx` / `courseData.ts` lọc bằng `testOutSupported(unit.id)` và bỏ qua thẻ `trace` khi đếm số câu chấm điểm; bài ôn (`ReviewScreen`) không lưu thẻ `trace` vào `mistakes`/SRS vì `isCard` trả `true`.
- **Kiểm thử:**
  - Thêm `apps/mobile/__tests__/customTrace.test.tsx` (kiểm `CUSTOM_TRACE_MIN_APP_BUILD`, `RN_APP_BUILD`, `resolveTraceTarget`, vẽ/chấm nét mới trên `TraceExerciseView`, chữ thiếu `traceGuide`, đồng bộ gói giữ `traceGuide` và lọc bài/`testOut` theo `1_001_000` / `1_001_001` / `0`).
  - `apps/mobile/__tests__/traceExercise.test.tsx` *(trùng PR nháp #561 — sửa 1 dòng)*: `expect(RN_APP_BUILD).toBe(1_001_001)`.
  - `apps/mobile/__tests__/contentRelease.test.ts`: dùng `RN_APP_BUILD + 1` thay cho hằng cứng `1_000_061`.

### Tệp trùng PR nháp #561

- Đã sửa tối thiểu: `apps/mobile/src/lesson/TraceExerciseView.tsx`, `apps/mobile/__tests__/traceExercise.test.tsx`.
- Không sửa: `apps/mobile/src/lesson/buildExercise.ts`, `apps/mobile/src/lesson/ExerciseViews.tsx`.

### Chưa kiểm

- Chưa chạy `pnpm build`, `pnpm lint:boundaries`, `pnpm test`, Jest của `apps/mobile` hay `tsc --noEmit` trong phiên này (chỉ đọc/sửa tệp; chờ người giao việc chạy kiểm).

## Sửa theo rà bảo mật (phiên agy CLI), 02/01/2027

Chỉ đọc/sửa tệp, KHÔNG chạy lệnh, KHÔNG sửa migration, KHÔNG đụng bài “a và o”.

1. **Tách dạng bài `traceLetter` để tương thích ngược RN 1.1.0 (`rn-v1.1.0`):**
   - `packages/contracts/src/course/schema.ts`: `trace` giữ nguyên chỉ nhận `z.enum(TRACE_GLYPHS)` như `main`; thêm `{ type: 'traceLetter', letter: letterId }`.
   - `packages/contracts/src/course/minAppBuild.ts`: thêm `traceLetter: CUSTOM_TRACE_MIN_APP_BUILD` vào `MIN_APP_BUILD_BY_TYPE`, bỏ nhánh đặc biệt `isTraceLetter(ref.glyph)`.
   - `packages/content/src/course/course.ts`, `verifiedXp.ts`, `packages/exercises/src/build.ts`, `apps/mfe-path/src/session/lessonSession.ts`, `startVerifiedXp.ts`, `apps/mfe-path/src/path/visibility.ts`, `apps/mobile/src/lesson/lessonSession.ts`, `TestOutScreen.tsx`, `verifiedProof.ts`, `apps/mobile/src/shell/courseData.ts`, `apps/mobile/src/lesson/buildExercise.ts` (sửa tối thiểu vì trùng PR nháp #561; không sửa `ExerciseViews.tsx`, `TraceExerciseView.tsx`), `apps/gateway/src/services/content/refs.ts`, `publish.ts`, `import/references.ts`, `apps/gateway/src/services/social/verifiedXpQuestions.ts`.
   - `apps/admin/src/content/labels.ts`, `ExerciseForm.tsx`, `LessonPreview.tsx`: giữ một lựa chọn “Tô chữ” trong dropdown, chọn chữ mới tự sinh `traceLetter`.
   - Test mô phỏng loader bản đã phát hành `rn-v1.1.0` ở `apps/mobile/__tests__/customTrace.test.tsx` chứng minh `trace` chứa `l<số>` làm RN 1.1.0 bỏ cả bản nội dung, còn `traceLetter` bị khóa build vẫn được nhận.
2. **Ngừng dùng mục đã phát hành đang có bản nháp:** `workflow.ts` (`deprecateItem` đánh dấu cả bản duyệt lẫn bản đang sửa và trả bản đang sửa; `approveItem` giữ cờ `deprecated` khi duyệt bản nháp) và `ItemEditor.tsx` (không giấu bản nháp, dùng `isDeprecated` từ cả `current` và `approved`).
3. **Bắt buộc `baseHash` khi gọi `deprecate`:** cập nhật `packages/api-client/src/admin.ts`, `apps/admin/src/content/api.ts`, `ItemEditor.tsx`, `apps/gateway/src/routes/admin/content.ts` (dùng `ContentBaseHashRequestSchema`), `workflow.ts` (`assertFresh` trả `409 stale` khi lệch).
4. **Nhật ký quản trị khi xóa hẳn mục/bài:** `deleteUnreleasedItem`, `deleteUnreleasedLesson`, `deprecateItem` (nhánh `removed: true`) trả `label` và `doc`, `routes/admin/content.ts` lưu vào `meta`.
6. **Kiểm “đang được dùng” trong `removeItem`:** bỏ qua bản `rejected` đã có phiên bản mới hơn thay thế (vẫn chặn nếu `rejected` đang là bản mới nhất).
7. **Phòng vệ trong `TraceExercise.tsx` và `resolveTrace.ts`:** kiểm `if (!current) return;` khi kết thúc nét, kiểm `!stroke` khi phát mẫu và `Object.hasOwn(STROKES, target)` khi tra `strokes.json`.
- **Chưa kiểm:** chưa chạy build, test, lint:boundaries hay e2e trong phiên này (chỉ đọc/sửa tệp).
