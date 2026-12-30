# Nhật ký: Áp dụng xưng hô và phương ngữ đã phát hành vào bài học và chấm điểm

- **Ngày:** 2026-12-26
- **Nhánh:** giữ nguyên nhánh hiện tại (không mở issue, không commit, không đổi nhánh theo yêu cầu)
- **Trạng thái kiểm tra:** ĐÃ VIẾT MÃ VÀ TEST, **CHƯA CHẠY LỆNH** (phiên này không được phép chạy lệnh shell: chưa chạy `build`, `test`, `lint:boundaries`, `size-limit`).

## Mục tiêu
Làm cho cặp xưng hô (`honorific_pair`) và mục phương ngữ (`dialect_entry`) đã phát hành có hiệu lực nhất quán trong bài học, bản chụp `a6`, băm đề (`diligenceDigest` / `verifiedXpDigest`) và chỗ chấm ở máy chủ (`diligenceScore` / `verifiedXpQuestions`), đồng thời giữ an toàn cho người học dùng gói cũ và không thêm dữ liệu nặng vào chunk client.

## Các tệp đã sửa
- `packages/content/src/course/situationsA6.ts`: `resolveSituation(s, pairs = getHonorificPairs())` dùng cặp xưng hô đã phát hành (mặc định `getHonorificPairs()`) để tính `explanationEn`; giữ nguyên `situations.ts` (không import `honorifics/`).
- `packages/content/src/dialects/dialectMap.ts`: `localizeText(text, dialect, entries?)` đọc `getDialectEntries()` thay vì `DIALECT_DICTIONARY` cố định, tự xóa cache theo `contentRevision()`, hỗ trợ truyền `entries` tường minh (an toàn cho chấm bản cũ ở server), và trả `nfc` khi bảng lọc rỗng.
- `packages/content/src/course/diligence.ts`: `diligenceDigest` hỗ trợ tùy chọn `honorificPairs`, `dialectEntries`, `deprecatedLearnerIds` qua `withPublished` và truyền `dialectEntries` vào `localizeText`. Khi không có trường ghi đè, băm giữ nguyên y hệt bản cũ.
- `packages/content/src/course/verifiedXp.ts`: tương tự `diligence.ts` cho `verifiedXpDigest`.
- `packages/exercises/src/build.ts`: đổi `HONORIFIC_PAIRS_20` → `getHonorificPairs()` (trong `pronounDistractors`, `situationDistractors`, `case 'pronoun'`) và `DIALECT_DICTIONARY` → `getDialectEntries()` (trong `case 'dialect'`). Không thêm import nặng mới.
- `apps/mfe-path/src/session/startDiligence.ts`: chụp toàn bộ `getContentSource()` (thay vì chỉ `{ words, sentences }`) để truyền đủ `honorificPairs`/`dialectEntries`/`deprecatedLearnerIds` vào `diligenceDigest`. (`startVerifiedXp.ts` đã truyền `getContentSource()`.)
- `apps/mfe-path/src/session/savedSession.ts`: đưa `honorificPairs`/`dialectEntries` (khi có) và `deprecatedLearnerIds` (cũng như thay đổi phương ngữ cho `dialect !== 'north'`) vào `fingerprint()` để phiên dở không lệch đáp án khi gói mới đổi nội dung. Khi chưa phát hành gì, dấu vân tay giữ nguyên.
- `apps/gateway/src/services/content/publish.ts`: thêm `recomputeA6Snapshots(bundle)` tính lại `a6` của `situations` và `dialogues` bằng `resolveSituation(s, pairs)` / `new HonorificInterpreter(pairs)` trong `prepareRelease` (chạy trước khi `schemaErrors`, `splitPacks`, `previewRelease`, `writeRelease`, `applyToProcess`). Nếu cặp được suy ra bị ngừng dùng (`deprecated`), giữ lại `s.a6.explanationEn` cũ để tình huống đang hoạt động không bị mất lời giải tiếng Anh.
- `apps/gateway/src/services/social/diligenceScore.ts`:
  - `gradingPlan` nhận thêm `version?: number` (lọc `lte(r.publishedAt, now)` khi không truyền `version`).
  - Dùng `withPublished` cho `honorificPairs`, `dialectEntries` và truyền `dialectEntries` vào `localizeText`.
  - Thêm `gradingPlanForHash` (ưu tiên bản mới nhất; nếu lệch băm thì khớp tối đa 10 bản phát hành gần đây nhất đã phát hành `<= now`).
- `apps/gateway/src/services/social/verifiedXpQuestions.ts`: cập nhật tương tự `diligenceScore.ts` (gồm cả pool nhiễu của `situation`).
- `apps/gateway/src/services/social/diligence.ts`: `beginRun` dùng `gradingPlanForHash`; `finishRun` truyền `run.version` vào `gradingPlan`.
- `apps/gateway/src/services/social/verifiedXp.ts`: `beginRun` dùng `gradingPlanForHash`; `finishRun` và `recordXpVoice` truyền `run.version` vào `gradingPlan`.

## Test đã thêm / cập nhật
- `packages/content/test/situations-stories.test.mjs`: kiểm `resolveSituation` với tham số `pairs` và với `setContentSource`.
- `packages/content/test/source.test.mjs`: kiểm `localizeText` cập nhật theo override/thêm mới/ngừng dùng/tham số `entries`/danh sách rỗng và kiểm `diligenceDigest`/`verifiedXpDigest` giữ nguyên băm mặc định nhưng đổi theo dữ liệu phát hành.
- `packages/exercises/src/build.test.ts`: kiểm `buildItem` cho `pronoun`, `dialect`, `meaning`, `build`, `situation` khi có override/thêm mới/ngừng dùng và khi quay về `BUNDLED`.
- `apps/mfe-path/src/session/savedSession.test.ts`: kiểm `fingerprint`/`loadSession` hủy phiên dở khi `honorificPairs`/`dialectEntries`/`deprecatedLearnerIds` thay đổi.
- `apps/gateway/test/published-honorific-dialect.test.mjs`: kiểm đầu-cuối `previewRelease`/`publish`/`rollback` với `a6`, `diligence`, `verifiedXp`, người học dùng gói v1 cũ cả lúc `start` lẫn lúc `finish` sau khi v2 phát hành, nhiễu từ cặp mới thêm `hp-1`, và mục bị `deprecated`.

## Phần chưa làm và lý do
1. **Không đổi các nhánh luật đóng A6 trong `HonorificInterpreter.interpret()`** khi `ctx` không có `pairId`: dữ liệu gốc `honorifics.json` có `explanation` khác câu chữ của `interpret()`, và các nhánh gia đình/thầy trò có tinh chỉnh giới tính (`ông/bà`, `bố/mẹ`, `thầy/cô`). Do đó, sửa `explanationEn` của cặp xưng hô sẽ cập nhật `situation.a6.explanationEn` lúc phát hành; sửa `speaker`/`listener`/`explanation` cập nhật ngay ở bài `pronoun` và màn M3/drawer, còn `a6.speaker`/`listener`/`explanation` của `situation` và `dialogue` vẫn theo luật A6 gốc.
2. **Không thêm trường `contentVersion` vào giao thức `DiligenceBegin` (cả streak và verified XP)** vì schema đang `.strict()`. Thay vào đó server dùng `gradingPlanForHash` giới hạn 10 bản phát hành gần nhất (khi lệch bản mới nhất), và `finishRun`/`recordXpVoice` chấm đúng `run.version` đã lưu.
3. **Không sửa `packages/content/src/course/speakable.ts`** (`commonTexts()` / `honorificTexts()` cho gói âm thanh `'chung'`), vì nằm ngoài phạm vi bài học và cách chấm; các gói âm thanh theo unit gọi `localizeText` đã tự nhận `dialectEntries` mới khi `audioPacks.ts` gọi `setContentSource(bundle)`.

## Cần người giao chạy để xác nhận
- `pnpm build`
- `pnpm --filter @vietlearning/content test`
- `pnpm --filter @vietlearning/exercises test`
- `pnpm --filter @vietlearning/mfe-path test`
- `pnpm --filter @vietlearning/gateway test`
- `pnpm lint:boundaries`
- `VITE_GATEWAY_URL=http://localhost:4000 pnpm --filter @vietlearning/host-shell build && pnpm --filter @vietlearning/host-shell size` (kiểm các chunk `dialectMap-*.js`, `build-*.js`, `celebration-*.js` vẫn dưới trần)
