# Quản trị soạn bài, đồng bộ về app: kế hoạch thực hiện

> **Cho agent thực thi (dự kiến Codex):** làm lần lượt từng task, mỗi task theo TDD (test đỏ trước, rồi code, rồi test xanh, rồi commit). Đánh dấu `- [ ]` khi xong. Chỉ cần đọc kế hoạch này, spec và `AGENTS.md`, không cần cuộc trò chuyện đã sinh ra chúng. Xong mỗi task thì ghi một dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` mục 3: làm gì, tệp nào, kiểm bằng lệnh gì.

**Mục tiêu:** soạn và duyệt bài học trên `apps/admin`, phát hành thành gói nội dung có số phiên bản. App người học tự tải phần đổi mà không phải cài bản mới. Chỉ bài dùng dạng bài mới mới cần cập nhật app.

**Kiến trúc:**
- DB là nguồn chính. Mỗi mục nội dung là một dòng `jsonb`, kiểm bằng Zod của `@vietlearning/contracts/course`, có nhiều bản (nháp / gửi duyệt / đã duyệt).
- Phát hành đóng mỗi unit thành một tệp băm nội dung trong `BlobStore` (vùng `content/`), kèm một manifest có số phiên bản.
- `packages/content` có thêm một **nguồn nội dung đổi được**. App nạp bản đã tải lúc khởi động và đổi bản mới khi không có bài đang chạy. Gateway nạp bản phát hành mới nhất.

**Công nghệ:** TypeScript, Fastify, Drizzle (Postgres/PGlite), Zod, React 18 + Vite, Vitest, `node --test`, Playwright. Thư viện mới, kiểm lại giấy phép trước khi cài:
- `exceljs` (MIT), `papaparse` (MIT), `yauzl` (MIT): đọc bảng tính, CSV, zip.
- `sharp` (Apache-2.0): xử lý ảnh.
- `@aws-sdk/client-s3` (Apache-2.0): ruột `r2`.
- `mammoth` (BSD-2) và `unpdf` (MIT): chỉ đợt 6.

**Spec:** `docs/superpowers/specs/2026-12-03-quan-tri-soan-bai-design.md` (đọc trước khi bắt đầu).

**Điều kiện bắt đầu:**
- Kế hoạch dự án 3 (`docs/superpowers/plans/2026-12-03-hoc-tu-dau-co-hinh.md`) đã xong Task 1–4 trên `main`, gồm subpath `@vietlearning/contracts/course`, `intro.ts`, route `/media`.
- Làm trên nhánh mới cắt từ `main` mới nhất.

## Ràng buộc chung

- 7 nguyên tắc trong `AGENTS.md`. `pnpm lint:boundaries` phải xanh. Không thêm thuật toán ngoài A1–A8: băm, so khác biệt và kiểm tham chiếu là xử lý dữ liệu thường, không phải thuật toán mới.
- Contract trước: mọi request/response mới có schema Zod trong `packages/contracts/src/api/content.ts` (tạo mới, export qua `@vietlearning/contracts/api`).
- Sửa DB:
  - sửa `packages/contracts/src/db/schema.ts`, rồi `pnpm --filter @vietlearning/gateway db:generate --name <ten>`;
  - không sửa migration cũ;
  - enum viết bằng `CHECK`, như các bảng 5a.
- Mọi chữ giao diện có `vi` và `en`: `apps/admin/src/i18n.tsx` cho trang quản trị, `defineMessages` trong `i18n.ts` của MFE cho app.
- Chữ từ AI hay từ tệp nhập chỉ render dạng chữ thuần (React text), không `dangerouslySetInnerHTML`.
- `packages/content` **không** phụ thuộc `@vietlearning/contracts` (`contracts` đã devDepend `content`). Kiểm Zod chỉ làm ở Gateway, ở test và ở `tools/`.
- Gói đầu của app: `pnpm --filter @vietlearning/host-shell size` không tăng quá 2 KB gzip. Mã đồng bộ nội dung nằm trong chunk lười.
- Cache âm thanh `becutit-audio-v1` và cache tranh `becutit-media-v1` giữ nguyên tên. Cache mới cho gói nội dung: `becutit-content-v1`.
- Không commit khóa. Biến mới vào `apps/gateway/.env.example` không kèm giá trị.
- Mọi thao tác ghi của quản trị ghi `admin_audit_log` qua `AuditLog` có sẵn. `action` theo dạng `content.<động từ>`, ví dụ `content.approve`.
- Giới hạn, đặt thành hằng trong `apps/gateway/src/services/content/limits.ts`:
  - tệp nhập ≤ 20 MB, zip ≤ 100 MB;
  - zip: tổng giải nén ≤ 200 MB, ≤ 2 000 tệp;
  - chữ trích ≤ 50 000 ký tự mỗi lần gửi AI;
  - ≤ 1 000 mục mỗi lần nhập;
  - ảnh tải lên ≤ 5 MB, âm thanh ≤ 5 MB và ≤ 15 giây.
- Mỗi task kết thúc với `pnpm build && pnpm test` xanh cho các package đã sửa.

## Điểm cần soi (không task nào tự nhiên kiểm, nên đã gắn test vào task sở hữu)

1. **Một mục đã duyệt đang có bản nháp sửa dở:** bản phát hành vẫn dùng bản đã duyệt cũ, không lấy nháp và không bỏ mục đó (Task 4).
2. **App đang giữa bài khi tải xong bản mới:** câu hỏi, đáp án và tiến độ của bài đang làm không đổi. Bản mới chỉ có hiệu lực ở bài kế tiếp (Task 6).
3. **Ngừng dùng một từ mà người học đã có thẻ ôn SM-2:** màn ôn tập và luyện tập không lỗi. Thẻ đó chỉ bị bỏ qua (`isResolvable` trả `false`), không bị xóa (Task 6).
4. **Bảng tính có chữ tiếng Việt dạng tổ hợp (NFD), hoặc CSV lưu bằng Excel (BOM, `;` thay `,`):** nhập ra chữ NFC đúng, không ra mục rác (Task 13).
5. **Phát hành hai lần liền không đổi gì:** vẫn ra số phiên bản mới, nhưng mọi `hash` unit giữ nguyên, nên app không tải lại gì (Task 4, Task 6).

---

## Đợt 1: đường ống DB → phát hành → app (chưa có trình sửa)

### Task 1: Contract cho kho nội dung, bản phát hành và manifest

**Tệp:**
- Sửa: `packages/contracts/src/course/schema.ts` (thêm `SentenceBankSchema`, `StorySchema`, `SituationSchema`, `DialogueSchema` khớp kiểu viết tay trong `packages/content/src/sentences/sentences.ts`, `course/stories.ts`, `course/situations.ts`, `course/dialogues.ts`), `packages/contracts/src/db/schema.ts`
- Tạo: `packages/contracts/src/course/bundle.ts` (export qua `./course`), `packages/contracts/src/course/minAppBuild.ts`, `packages/contracts/src/api/content.ts`
- Migration mới: `pnpm --filter @vietlearning/gateway db:generate --name content_authoring`
- Test: `packages/contracts/test/course-bundle.test.mjs`, `apps/gateway/test/content-schema-migration.test.mjs` (theo mẫu `ban-be-schema-migration.test.mjs`)

**Giao diện:**
- `CONTENT_KINDS = ['course','unit','word','sentence','letter','rime','syllable','media','situation','story','dialogue'] as const`; `ContentKind`.
- Mục `course` (một dòng duy nhất, mã `vi-a1`) có `doc = { id: 'vi-a1', unitIds: string[] }`. **Đây là nơi lưu bền thứ tự unit.** Nó được sửa, duyệt và phát hành như mọi mục khác. Xếp lại unit = sửa mục này. Unit mới tạo được nối vào cuối `unitIds` trong bản nháp của `course`. `CourseOrderSchema` = `{ id: z.literal('vi-a1'), unitIds: z.array(z.string()).min(1) }`. Mã `course` không cấp bằng `ID_PREFIX`.
- `ID_PREFIX: Record<Exclude<ContentKind, 'course'>, string>` = `unit:'u'`, `word:'w'`, `sentence:'cs'`, `letter:'l'`, `rime:'r'`, `syllable:'y'`, `media:'m'`, `situation:'hs'`, `story:'st'`, `dialogue:'d'`.
  - Kiểm lại tiền tố truyện và hội thoại bằng JSON thật. Câu cũ `s*` giữ mã cũ. Mã mới của câu luôn là `cs*`.
- `MediaAssetSchema` (dự án 3) thêm `file: z.string().regex(/^[a-f0-9]{64}\.(svg|webp)$/).optional()`: tên tệp bất biến trong `content/media/`. Đây là liên kết bền từ mã tranh `m<n>` tới tệp, để phát hành sinh gói tranh mà không cần trạng thái trong bộ nhớ. Sửa cùng lúc kiểu viết tay `MediaAsset` trong `packages/content`. Mục tranh đã duyệt mà thiếu `file` (tranh Fluent seed từ dự án 3) thì lấy tên tệp từ gói tranh dự án 3 lúc seed (Task 3) và ghi vào `file`.
- `schemaFor(kind: ContentKind): z.ZodTypeAny`: trả schema đầy đủ của một mục theo loại.
- `draftSchemaFor(kind: ContentKind): z.ZodTypeAny`: cùng schema nhưng **bỏ `id` và `reviewed`** (`.omit({ id: true, reviewed: true })`; với schema không có `reviewed` thì chỉ bỏ `id`). Dùng cho mục mới chưa có mã: soạn tay (Task 7) và dòng nhập không có `id` (Task 13). Máy chủ luôn tự đặt hai trường này.
- `ContentBundleSchema`: `{ course: CourseSchema, words, sentences, letters, rimes, syllables, media, situations, stories, dialogues }`. Mỗi trường là mảng schema tương ứng.
  - `UnitPackSchema`: `{ unit: UnitSchema, items: Partial<bundle trừ course> }`, chỉ chứa mục unit đó tham chiếu.
  - `SharedPackSchema`: phần còn lại, gồm mọi câu `s*` và mục dùng chung nhiều unit. Quy tắc cụ thể: mục được ≥ 2 unit tham chiếu, hoặc không unit nào tham chiếu, vào `shared`.
- `ContentManifestSchema`: `{ version: int ≥ 1, publishedAt: string ISO, units: Record<unitId, { hash: sha256hex, order: int, lessons: Record<lessonId, int ≥ 0>, testOut: int ≥ 0 }>, shared: { hash } }`.
  - `order` lấy từ vị trí của unit trong `course.unitIds` của bản phát hành. Spec không ghi trường này, nhưng client cần nó.
  - `testOut` là build tối thiểu của **bộ câu kiểm tra vượt unit**, bằng `refsMinAppBuild(unit.testOut ?? [])`.
- `refsMinAppBuild(refs: readonly ExerciseRef[]): number`: lấy max của bảng trên các `type`. `lessonMinAppBuild(lesson) = refsMinAppBuild(lesson.exercises)`.
- `MIN_APP_BUILD_BY_TYPE: Record<ExerciseRef['type'], number>`. Mọi loại hiện có (kể cả 4 loại của dự án 3) = `0`. Thêm dạng bài mới = thêm một dòng ghi `versionToBuild` của bản app đầu tiên hỗ trợ nó (`apps/host-shell/scripts/version.mjs`).
- `lessonMinAppBuild(lesson: Lesson): number`: lấy max của bảng trên các `exercises[].type`. Loại không có trong bảng thì ném lỗi, để phát hành bị chặn.
- Bảng DB (bảng mới đánh số tiếp theo trong `schema.ts`):
  - `content_entries`:
    - cột: `id text`, `kind text`, `rev integer`, `status text` (`draft|in_review|approved|rejected|superseded`), `origin text` (`manual|import:xlsx|import:csv|import:zip|import:json|import:ai|seed`), `doc jsonb`, `editedBy uuid null` (`on delete set null`), `editedAt`, `reviewedBy uuid null`, `reviewedAt null`, `rejectReason text null`, `deprecated boolean default false`;
    - khóa chính `(id, rev)`; index `(kind, status)`;
    - unique một phần: nhiều nhất một `approved` và nhiều nhất một bản đang sửa (`draft` hoặc `in_review`) cho mỗi `id`.
  - `content_id_seq`: `kind` là khóa chính, `next integer`. Cấp mã tăng dần, không dùng lại.
  - `content_releases`: `version integer` là khóa chính, `publishedAt`, `publishedBy uuid null`, `manifest jsonb`, `rolledBackFrom integer null`, `snapshot jsonb` (toàn bộ bundle đã phát hành, để quay lại), `audioMap jsonb` (`Record<"<unitId>-<dialect>", Record<text, audioKey>>`: đúng nội dung các gói âm thanh của bản đó, để quay lại cả âm thanh).
  - `content_audio`:
    - cột: `id uuid`, `text text`, `dialect text` (`north|central|south`), `blobKey text`, `sha256 text`, `status` (cùng enum trạng thái), `origin` (`seed|upload|record|worker`), `editedBy`, `reviewedBy`, `needsHuman boolean`, `createdAt`;
    - unique một phần `(text, dialect)` khi `approved`.
  - `content_jobs`: `id uuid`, `kind text` (`import|tts`), `status` (`queued|running|ready|failed|accepted`), `payload jsonb`, `result jsonb null`, `error text null`, `createdBy uuid null`, `lockedBy text null`, `lockedUntil null`, `createdAt`, `updatedAt`.
  - `tts_stations`: `id uuid`, `name text`, `tokenHash text unique`, `createdBy`, `createdAt`, `revokedAt null`.
- `packages/contracts/src/api/content.ts`: schema request/response cho các route ở Task 3, 4, 7, 9, 11, 12, 13, 14. Mỗi task thêm phần của mình vào tệp này, trước khi viết route.

- [ ] **Bước 1: test đỏ** `course-bundle.test.mjs`:
  - dựng bundle từ toàn bộ export của `@vietlearning/content`; `ContentBundleSchema.safeParse(bundle).success === true`, khi hỏng thì in `issues`;
  - `lessonMinAppBuild` của mọi bài hiện có = `0`;
  - `lessonMinAppBuild({ ...lesson, exercises: [{ type: 'khongCo' }] })` ném lỗi;
  - `ContentManifestSchema` từ chối `hash` không phải 64 ký tự hex.

  Test migration: bảng tồn tại trên PGlite; chèn hai dòng `approved` cùng `id` bị từ chối.
- [ ] **Bước 2:** `pnpm --filter @vietlearning/contracts build && pnpm --filter @vietlearning/contracts test` → FAIL.
- [ ] **Bước 3:** viết schema và bảng, sinh migration.
- [ ] **Bước 4:** `pnpm build && pnpm --filter @vietlearning/contracts test && pnpm --filter @vietlearning/gateway test` → PASS.
  - Nếu máy có Postgres (`DATABASE_URL`), chạy thêm migration trên Postgres theo cách `deploy-migrate.test.mjs`. Spec 5.10 yêu cầu migration chạy được trên cả hai.
- [ ] **Bước 5:** commit `feat(contracts): kho nội dung, bản phát hành, manifest`.

### Task 2: Nguồn nội dung đổi được trong `packages/content`

**Tệp:**
- Tạo: `packages/content/src/source.ts`
- Sửa:
  - `packages/content/src/course/course.ts`, `course/stories.ts`, `course/situations.ts`, `course/dialogues.ts`, `course/intro.ts` (dự án 3), `sentences/sentences.ts`, `course/speakable.ts`, `src/index.ts`;
  - mọi chỗ dùng hằng cũ. Tại thời điểm viết kế hoạch gồm: `apps/gateway/scripts/prebuild-tts.ts`, `apps/gateway/src/routes/practice.ts`, `apps/gateway/src/services/chat/newWords.ts`, `apps/mfe-path/src/{LessonScreen,PathHome,TestOutScreen}.tsx`, `apps/mfe-path/src/motivation/Motivation.tsx`, `apps/mfe-practice/src/drills/generateDrills.ts`, `apps/mfe-practice/src/sentence/SentenceBuilderScreen.tsx`, `packages/exercises/src/build.ts` và các test liên quan. Tìm lại bằng `grep -rnE "\b(COURSE|COURSE_WORDS|COURSE_SENTENCES|ALL_SENTENCES|SENTENCE_ITEMS|STORIES|SITUATIONS|DIALOGUES|LETTERS|RIMES|SYLLABLES|MEDIA)\b" apps packages --include=*.ts --include=*.tsx`.
- Test: `packages/content/test/source.test.mjs`

**Giao diện (export qua `@vietlearning/content`):**
- `interface ContentBundle`: viết tay, cùng hình với `ContentBundleSchema`, gồm `course: Course` và các mảng.
- `BUNDLED: ContentBundle`: dựng từ JSON trong `src/data/`, như hiện nay.
- `setContentSource(b: ContentBundle): void`: thay nguồn, dựng lại mọi `Map` tra cứu, tăng `contentRevision()`.
- `getContentSource(): ContentBundle`, `contentRevision(): number`.
- Hàm đọc thay cho hằng: `getCourse()`, `getCourseWords()`, `getCourseSentences()`, `getAllSentences()`, `getSentenceItems()`, `getStories()`, `getSituations()`, `getDialogues()`, `getLetters()`, `getRimes()`, `getSyllables()`, `getMedia()`. **Xóa** các hằng cũ để trình biên dịch chỉ ra hết chỗ phải sửa.
- `findLesson`, `findWord`, `findSentence`, `findStory`, `findSituation`, `findLetter`, `findRime`, `findSyllable`, `findMedia`, `dialogueForUnit`, `speakableTexts` giữ nguyên chữ ký và đọc nguồn hiện tại.
- Lọc bài theo bản app:
  - `setRuntimeAppBuild(build: number): void`: `build <= 0` (bản dev) nghĩa là hỗ trợ mọi bài.
  - `lessonSupported(lessonId: string): boolean`: so `minAppBuild` của bài với build đang chạy.
  - `setLessonMinBuilds(m: Record<string, number>): void`: gọi kèm `setContentSource` khi nạp gói. Bản mang sẵn mặc định là `{}`, tức mọi bài đều `0`.
  - `setTestOutMinBuilds(m: Record<unitId, number>): void` và `testOutSupported(unitId: string): boolean`: cùng cách, cho bộ kiểm tra vượt unit.
- Không thêm `Map` toàn cục nào ngoài `source.ts`. Các mô-đun khác đọc qua `getContentSource()` hoặc hàm dựng chỉ mục lười có nhớ theo `contentRevision()`.

- [ ] **Bước 1: test đỏ** `source.test.mjs`:
  - `setContentSource({ ...BUNDLED, words: [...BUNDLED.words, { id: 'w9999', vi: 'thử', en: 'test', reviewed: true }] })` → `findWord('w9999')?.vi === 'thử'`;
  - `setContentSource(BUNDLED)` → `findWord('w9999') === undefined`;
  - `contentRevision()` tăng sau mỗi lần đặt;
  - `setRuntimeAppBuild(1000000); setLessonMinBuilds({ 'u1-l1': 2000000 })` → `lessonSupported('u1-l1') === false`, `lessonSupported('u1-l2') === true`;
  - `setRuntimeAppBuild(0)` → mọi bài `true`.
- [ ] **Bước 2:** `pnpm --filter @vietlearning/content build && pnpm --filter @vietlearning/content test` → FAIL.
- [ ] **Bước 3:** viết `source.ts`, chuyển các mô-đun sang đọc nguồn, sửa mọi chỗ dùng.
  - Trong React, đọc trong thân component (không ở cấp mô-đun), để lần render sau thấy nguồn mới.
- [ ] **Bước 4:** `pnpm build && pnpm test` → PASS. `pnpm lint:boundaries` xanh. `pnpm --filter @vietlearning/host-shell size` không tăng.
- [ ] **Bước 5:** commit `refactor(content): nguồn nội dung đổi được, hằng thành hàm đọc`.

### Task 3: Kho nội dung ở Gateway + nạp ban đầu

**Tệp:**
- Tạo: `apps/gateway/src/services/content/repo.ts`, `services/content/seed.ts`, `services/content/refs.ts`, `apps/gateway/scripts/content-seed.ts` (lệnh `pnpm --filter @vietlearning/gateway content:seed`)
- Sửa: `apps/gateway/package.json` (script), `apps/gateway/src/app.ts` (khi DB trống và `NODE_ENV !== 'production'` thì tự seed lúc khởi động)
- Test: `apps/gateway/test/content-seed.test.mjs`, `apps/gateway/test/content-refs.test.mjs`

**Giao diện:**
- `ContentRepo` (hàm thuần nhận `db`):
  - `listCurrent(db, kind?)`: mỗi `id` lấy một dòng, ưu tiên bản đang sửa nếu có, rồi bản `approved`.
  - `getApproved(db, id)`, `getEditing(db, id)`.
  - `allApproved(db): Promise<ContentBundle>`: dựng `course.units` **theo `unitIds` của mục `course` đã duyệt**. Unit đã duyệt mà không có trong `unitIds` thì không vào (lỗi `orphan_unit` ở bước kiểm phát hành). Mục `deprecated` không vào.
  - `allocateId(db, kind): Promise<string>`: tăng `content_id_seq` trong giao dịch, trả `ID_PREFIX[kind] + n`.
- `collectRefs(kind, doc): { kind: ContentKind; id: string }[]`: liệt kê mọi tham chiếu của một mục.
  - Đi qua mọi trường `ExerciseRef`, `Syllable.onset/rime`, `image`, câu, truyện, tình huống, hội thoại.
  - Một bảng `switch` theo `ExerciseRef['type']`, có nhánh `never` để thêm loại mới là trình biên dịch nhắc.
- `brokenRefs(bundle): { from: string; to: string }[]`.
- `seedFromBundled(db, bundle = BUNDLED, now)`:
  - mỗi mục một dòng `rev = 1`, `origin: 'seed'`;
  - thêm một mục `course` `approved` với `unitIds` đúng thứ tự `BUNDLED.course.units`;
  - mục có `reviewed: false` thành `draft`; còn lại (kể cả unit không có cờ) thành `approved`;
  - đặt `content_id_seq` = mã số lớn nhất của mỗi loại + 1;
  - chép mọi tệp `.wav` mà các gói âm thanh hiện có trỏ tới (`FileAudioStore` trong `TTS_AUDIO_DIR`) vào `BlobStore` khóa `content/audio/<sha>.wav`, thêm dòng `content_audio` `approved`, `origin: 'seed'`;
  - chạy lại thì không nhân đôi: DB đã có mục thì bỏ qua và trả `{ skipped: true }`.
- Sau khi seed thì gọi `publish` (Task 4) để tạo bản phát hành số 1. Task 4 chưa xong thì lệnh seed dừng ở bước nạp, Task 4 nối thêm.

- [ ] **Bước 1: test đỏ:**
  - seed vào PGlite mới: số dòng mỗi `kind` = số mục trong `BUNDLED`;
  - mục `reviewed: false` (thêm một mục mẫu vào bundle test nếu dữ liệu thật không có) có `status = 'draft'`;
  - seed lần hai trả `skipped: true` và không đổi số dòng;
  - `allocateId(db,'word')` sau seed trả mã lớn hơn mọi `w*` có sẵn;
  - `brokenRefs(BUNDLED)` rỗng; bundle có bài trỏ `w99999` thì có đúng một lỗi.
- [ ] **Bước 2:** `pnpm --filter @vietlearning/gateway test` → FAIL.
- [ ] **Bước 3:** cài đặt.
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(gateway): kho nội dung trong DB, lệnh nạp ban đầu`.

### Task 4: Phát hành, quay lại, API công khai, Gateway dùng bản mới nhất

**Tệp:**
- Tạo: `apps/gateway/src/services/content/publish.ts`, `apps/gateway/src/routes/contentRelease.ts`
- Sửa: `apps/gateway/src/app.ts` (đăng ký route; lúc khởi động nạp bản mới nhất vào `setContentSource`), `packages/contracts/src/api/content.ts`
- Test: `apps/gateway/test/content-publish.test.mjs`

**Giao diện:**
- `publish(db, blob, { actorUserId, now }): Promise<{ version: number; excluded: { unitId?: string; lessonId?: string; reason: 'unapproved_ref' }[]; errors: { from: string; to: string; reason: 'broken_ref' | 'schema' }[] }>`
  - Lấy `allApproved`, rồi bỏ khỏi bản phát hành mọi bài trỏ tới mục không có bản `approved`.
    - Bài đó đã có trong bản trước thì giữ bản cũ của bài, lấy từ `snapshot` của bản trước.
    - Unit không còn bài nào thì bỏ cả unit, cũng giữ bản cũ nếu có.
  - Còn `brokenRefs` hay lỗi schema thì không ghi gì và trả `errors`. Route trả 422.
  - Đóng `UnitPack` / `SharedPack` bằng JSON **ổn định**: khóa sắp xếp, không khoảng trắng.
    - Lưu `content/packs/<sha256>.json` qua `blob.put`. Bỏ qua nếu `blob.exists` (Task 10). Trước Task 10, dùng `get` khác `null`.
  - Ghi `content_releases` với `version = max + 1` trong một giao dịch, rồi gọi `setContentSource` + `setLessonMinBuilds` của chính tiến trình Gateway.
- `rollback(db, blob, toVersion, actor)`: phát hành lại `snapshot` **và `audioMap`** của `toVersion` thành bản mới, `rolledBackFrom = toVersion`. Gói âm thanh được ghi lại từ `audioMap` đã lưu, không tính lại từ `content_audio` hiện tại (Task 12).
- Route công khai (không token, rate limit theo IP như `/v1/app/version`):
  - `GET /v1/content/manifest`:
    - trả manifest mới nhất;
    - header `ETag: "v<version>"` và `cache-control: no-cache`;
    - `If-None-Match` khớp thì 304;
    - chưa có bản nào thì 404 `no_release`.
  - `GET /v1/content/packs/:hash.json`:
    - `hash` phải khớp `/^[a-f0-9]{64}$/`, sai thì 404;
    - `cache-control: public, max-age=31536000, immutable`, `cross-origin-resource-policy: cross-origin`.
- Route quản trị (`/admin/v1/content/...`) nằm ở Task 9. Task này chỉ export hàm.

- [ ] **Bước 1: test đỏ:**
  - seed rồi publish → `version === 1`; `GET /v1/content/manifest` trả 200 với số unit bằng `BUNDLED.course.units.length`;
  - gửi lại với `If-None-Match: "v1"` → 304;
  - tải `packs/<hash>.json` của một unit → qua `UnitPackSchema`, băm sha256 của thân khớp `hash`;
  - **Điểm cần soi 1:** thêm bản `draft` rev 2 cho một từ đã duyệt, publish → gói của unit chứa từ đó vẫn có `vi` của rev 1;
  - **Điểm cần soi 5:** publish hai lần không đổi gì → `version` 2 và 3, mọi `units[*].hash` giống nhau;
  - thêm bài trỏ tới một từ chỉ có `draft` → bài đó không có trong `manifest.units[u].lessons`, nằm trong `excluded`, phát hành vẫn thành công;
  - bài trỏ `w99999` (không tồn tại) → `errors` có một mục, `content_releases` không thêm dòng;
  - `rollback(…, 1)` → `version` mới, `rolledBackFrom === 1`, hash các unit bằng bản 1;
  - seed (thứ tự `u0a`…`u0e`, `u1`…`u3` khi đã có dự án 3) → khởi động lại Gateway trên cùng DB → publish → `manifest.units[*].order` vẫn đúng thứ tự đó;
  - sửa `course.unitIds` (đảo hai unit), duyệt, publish → `order` đổi theo; khởi động lại Gateway thì `getCourse().units` theo thứ tự mới;
  - unit có `testOut` dùng một loại có build > 0 (thêm tạm một dòng giả vào bảng trong test) → `manifest.units[u].testOut` bằng build đó.
  - Gateway khởi động lại trên cùng DB thì `findWord` thấy mục của bản mới nhất.
- [ ] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt. Nối lệnh seed (Task 3) để tạo bản số 1.
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(gateway): phát hành gói nội dung, quay lại, manifest công khai`.

### Task 5: Bản mang sẵn = ảnh chụp bản phát hành

**Tệp:**
- Tạo: `tools/content/snapshot.mjs` (lệnh gốc `pnpm content:snapshot --from <gateway-url>`), `packages/content/src/data/release.json`, `packages/contracts/test/content-snapshot.test.mjs`
- Sửa: `package.json` gốc (script), `.claude/skills/kiem-truoc-khi-gop/SKILL.md` (thêm bước: đổi `packages/content/src/data/**` mà `release.json` không đổi ⇒ dừng, chạy `content:snapshot`)

**Giao diện:**
- `snapshot.mjs`:
  - tải manifest + mọi gói, kiểm băm từng gói, ráp lại thành `ContentBundle`;
  - ghi đè các tệp JSON trong `packages/content/src/data/course/` và `src/data/sentences.json`, theo đúng cách chia tệp hiện có;
  - ghi `release.json` = `{ version, publishedAt, contentHash, lessonMinBuilds, testOutMinBuilds }`, trong đó `contentHash` là sha256 của JSON ổn định của bundle;
  - lỗi mạng hay sai băm thì không ghi tệp nào.
- `BUNDLED` đọc `release.json` để gọi `setLessonMinBuilds` mặc định.
- Test (`node --test`, chạy được ở CI không DB): `contentHash` trong `release.json` bằng băm tính lại từ `BUNDLED`.
  - Lần đầu tạo `release.json` bằng một bước trong script: `--from-bundled` tính từ dữ liệu hiện có, không cần Gateway.

- [x] **Bước 1: test đỏ** `content-snapshot.test.mjs` (băm khớp). Sửa một chữ trong `words.json` thì test đỏ. Thử tay rồi hoàn lại.
- [x] **Bước 2:** FAIL (chưa có `release.json`).
- [x] **Bước 3:** viết script, chạy `pnpm content:snapshot --from-bundled`, rồi chạy thử `--from http://localhost:4000` với Gateway dev đã seed.
  - Kết quả phải không đổi nội dung, chỉ có thể đổi thứ tự khóa. Nếu có diff ngoài thứ tự khóa thì Task 3/4 làm sai.
- [x] **Bước 4:** PASS.
- [x] **Bước 5:** commit `feat(tools): ảnh chụp bản phát hành làm bản mang sẵn`.

### Task 6: Đồng bộ nội dung ở app

**Tệp:**
- Tạo: `apps/host-shell/src/content/` gồm `store.ts` (lưu/đọc Cache Storage), `sync.ts` (hỏi manifest, tải gói đổi), `apply.ts` (đổi nguồn khi không bận), `boot.ts` (nạp bản đã tải lúc khởi động), test cạnh từng tệp
- Sửa:
  - `apps/host-shell/src/main.tsx`: gọi `setRuntimeAppBuild(Number(import.meta.env.VITE_APP_BUILD) || 0)`, chạy `boot` (chunk lười) trước khi render route học. Chờ tối đa 800 ms, quá thì dùng bản mang sẵn.
  - `apps/host-shell/src/update/start.ts`: đặt lịch hỏi manifest cùng nhịp với kiểm cập nhật (mở app, quay lại app, mỗi 6 giờ, không dưới 30 phút).
  - `apps/mfe-path/src/path/visibility.ts`, `pathModel.ts`: bài `!lessonSupported(id)` bị ẩn khỏi lộ trình, không tính vào tiến độ unit và `nextLesson`. Unit chỉ ẩn khi mọi bài bị ẩn.
  - `apps/mfe-path/src/PathHome.tsx` và `TestOutScreen.tsx`: `!testOutSupported(unitId)` thì ẩn nút "Kiểm tra vượt". Mở thẳng route kiểm tra (gõ URL, link cũ) thì hiện dòng `updateForLessons` và nút quay lại, **không** truyền `unit.testOut` vào `SessionRunner`.
  - `apps/mfe-path/src/LessonScreen.tsx`: cổng tương tự cho **mọi** bài (không chỉ bài `roleplay`). `!lessonSupported(lesson.id)` thì hiện `updateForLessons` + nút quay lại, không gọi `SessionRunner`. Chặn được cả URL đã lưu và link cũ.
  - `apps/mfe-path/src/PathHome.tsx`: có bài bị ẩn thì hiện một dòng `updateForLessons` dẫn tới luồng cập nhật của dự án 8.
  - `apps/mfe-path/src/i18n.ts`.
- Test: `store.test.ts`, `sync.test.ts`, `apply.test.ts`, `boot.test.ts`; bổ sung `apps/mfe-path/src/path/visibility.test.ts`, `pathModel.test.ts`

**Giao diện:**
- `CONTENT_CACHE = 'becutit-content-v1'`. Lưu `manifest.json` cùng các `packs/<hash>.json`.
- `syncContent(deps: { baseUrl: string; fetch: typeof fetch; now(): number }): Promise<'unchanged' | 'downloaded' | 'failed'>`:
  - gửi `If-None-Match` theo bản đang lưu;
  - chỉ tải gói có `hash` chưa có trong cache, kiểm sha256 bằng `crypto.subtle`;
  - đủ mọi gói thì mới ghi manifest mới (ghi manifest cuối cùng);
  - xóa gói không còn được manifest nào trỏ tới;
  - lỗi thì trả `'failed'`, giữ nguyên bản cũ, không ném lỗi, không hiện gì.
- `assembleBundle(manifest, packs): ContentBundle`: ráp gói, **giữ thứ tự `order`**.
- `applyWhenIdle(bundle, lessonMinBuilds, deps: { isBusy(): boolean; onBusyChange(cb): () => void })`:
  - không bận thì gọi ngay `setContentSource` + `setLessonMinBuilds` + `setTestOutMinBuilds` (lấy từ `manifest.units[*].lessons` và `.testOut`), rồi phát sự kiện `content:updated` trên EventBus của `packages/shared`;
  - bận thì chờ tới lúc hết bận;
  - "bận" dùng lại `apps/host-shell/src/update/busy.ts` (màn bài học/bài tập).
- `PathHome` nghe `content:updated` để vẽ lại.
- Chữ mới (vi/en): `updateForLessons` "Cập nhật app để học phần này" / "Update the app to study this part".

- [x] **Bước 1: test đỏ** (mock `fetch` + `caches` theo cách `packages/exercises/src/audio/coursePlayer.test.ts`):
  - manifest có 3 unit, cache đã có 2 hash giống → chỉ gọi `fetch` cho 1 gói;
  - gói tải về sai băm → `'failed'`, manifest cũ còn nguyên;
  - fetch ném lỗi (offline) → `'failed'`, `getContentSource()` vẫn là bản cũ;
  - 304 → `'unchanged'`, không tải gói nào;
  - **Điểm cần soi 5:** manifest mới chỉ đổi `version` → `'unchanged'` về mặt gói (không fetch gói);
  - **Điểm cần soi 2:** `applyWhenIdle` khi `isBusy() === true` → `contentRevision()` không đổi; hết bận → đổi đúng một lần và phát `content:updated`;
  - `boot` khi cache trống (offline lần đầu) → dùng `BUNDLED`, không chờ quá 800 ms (đồng hồ giả);
  - `visibility.test.ts`: bài có `minAppBuild` > build → không có trong danh sách hiện, `nextLesson` bỏ qua nó, tiến độ unit tính trên các bài còn lại;
  - `testOut` của unit có build > build app → không có nút kiểm tra vượt; render `TestOutScreen` của unit đó → có chữ "Update the app to study this part", `SessionRunner` không được gọi;
  - render thẳng `LessonScreen` của một bài thường (không roleplay) có `minAppBuild` > build app → có chữ "Update the app to study this part", `SessionRunner` và `buildItem` không được gọi;
  - **Điểm cần soi 3:** `pathModel.test.ts` hoặc test luyện tập: nguồn mới thiếu một từ mà thẻ ôn trỏ tới → `isResolvable` của ref đó `false`, màn ôn không ném lỗi.
- [x] **Bước 2:** `pnpm --filter @vietlearning/host-shell test && pnpm --filter @vietlearning/mfe-path test` → FAIL.
- [x] **Bước 3:** cài đặt.
- [x] **Bước 4:** PASS. `pnpm --filter @vietlearning/host-shell size` tăng ≤ 2 KB gzip. Nếu vượt thì mã đồng bộ đang nằm trong gói đầu, phải chuyển ra chunk lười.
- [x] **Bước 5:** commit `feat(host-shell): tải gói nội dung đổi ở nền, đổi bản khi không có bài đang chạy`.

**Kiểm đợt 1:** chạy Gateway dev, sửa tay một từ trong DB (SQL), rồi `publish` bằng script tạm. App web đang mở thấy từ mới ở bài kế tiếp. Ghi kết quả vào nhật ký. Skill `kiem-truoc-khi-gop` + `kien-truc` xem lại (DB), rồi mới gộp đợt 1.

---

## Đợt 2: trình sửa mẫu + duyệt + trang phát hành

### Task 7: API soạn và duyệt

**Tệp:**
- Tạo: `apps/gateway/src/routes/admin/content.ts`, `apps/gateway/src/services/content/workflow.ts`
- Sửa: `apps/gateway/src/routes/admin/index.ts` (đăng ký dưới `/content`), `apps/gateway/src/pipeline/adminHook.ts` (`requireAdmin` nhận `StaffRole | StaffRole[]`, khớp bất kỳ; `owner` vẫn qua mọi vai trò như `hasRole` hiện nay), `packages/contracts/src/api/content.ts`
- Test: `apps/gateway/test/admin-content.test.mjs` (dùng `admin-helpers.mjs`)

**Giao diện (dưới `/admin/v1/content`):**

> **Quy ước vai trò cho mọi bảng route trong kế hoạch này (Task 7, 9, 11, 12, 13, 13b):** ô "editor" nghĩa là `requireAdmin(['editor', 'reviewer'])`. Theo spec mục 5.3, reviewer cũng được soạn, sửa nháp, nhập tệp, thu/tải âm thanh và chọn tranh. `hasRole` hiện chỉ cho `owner` vượt mọi vai trò; reviewer không tự thỏa `editor`, nên phải liệt kê cả hai. Ô "reviewer" nghĩa là `requireAdmin('reviewer')`. Ô "owner" nghĩa là `requireAdmin('owner')`. Quy tắc không tự duyệt giữ nguyên.

| Route | Vai trò | Việc |
|---|---|---|
| `GET /items?kind=&status=&q=&origin=` | editor, reviewer | Danh sách hiện tại. `q` tìm không dấu: bỏ dấu cả hai phía bằng `normalize('NFD')` rồi bỏ ký tự `\p{M}`, `đ` → `d` |
| `GET /items/:id` | editor, reviewer | Bản đang sửa + bản đã duyệt + các rev trước |
| `POST /items` `{ kind, doc }` | editor | Kiểm `doc` bằng `draftSchemaFor(kind)`, rồi cấp mã, đặt `doc.id` và `doc.reviewed = false`, kiểm lại bằng `schemaFor(kind)`, tạo `draft` rev 1, `origin: 'manual'`. Bỏ mọi `id`/`reviewed` client gửi |
| `PUT /items/:id` `{ doc, baseRev }` | editor | Sửa bản đang sửa, hoặc tạo bản nháp mới từ bản đã duyệt. `baseRev` lệch thì 409 `stale` |
| `POST /items/:id/submit` | editor | `draft` → `in_review` |
| `POST /items/:id/approve` | reviewer | `in_review` → `approved`. Bản `approved` cũ → `superseded`. Đặt `doc.reviewed = true`. Người duyệt là `editedBy` thì 403 `self_review` |
| `POST /items/:id/reject` `{ reason }` | reviewer | → `rejected` kèm lý do. Bản này vẫn sửa tiếp được: `PUT` tạo rev mới `draft` |
| `POST /items/:id/deprecate` | reviewer | `deprecated = true` ở bản `approved`. Mục chưa từng phát hành thì xóa hẳn các bản nháp |

- Kiểm khi `POST`/`PUT`:
  - `schemaFor(kind)` qua thì mới lưu, sai thì 422 kèm `issues`;
  - `collectRefs` trỏ tới mã không có trong DB thì 422 `broken_ref`. Spec yêu cầu chặn lưu khi trỏ tới mục không tồn tại.
- Mọi route ghi `admin_audit_log` với `action` = `content.create|update|submit|approve|reject|deprecate`, `targetType` = `kind`, `targetId` = `id`.

- [x] **Bước 1: test đỏ:**
  - editor tạo từ → mã `w<n>`, trạng thái `draft`;
  - tài khoản **chỉ có vai trò `reviewer`** (không có `editor`) tạo, sửa, gửi duyệt một từ → 200; cũng gọi được `POST /import` (Task 13) và `POST /media/upload` (Task 11); duyệt chính mục đó → 403 `self_review`;
  - editor gọi `approve` → 403;
  - reviewer duyệt mục do chính mình sửa lần cuối → 403 `self_review`; reviewer khác duyệt → 200;
  - `support` gọi `GET /items` → 403;
  - `PUT` với `baseRev` cũ → 409;
  - `doc` sai schema → 422;
  - trỏ tới `w99999` → 422 `broken_ref`;
  - sửa mục đã duyệt → bản `approved` vẫn còn, có thêm bản `draft`;
  - `q=ca` tìm thấy "cá" và "cà";
  - mỗi thao tác ghi có một dòng `admin_audit_log`.
- [x] **Bước 2:** FAIL.
- [x] **Bước 3:** cài đặt.
- [x] **Bước 4:** PASS.
- [x] **Bước 5:** commit `feat(gateway): API soạn và duyệt nội dung`.

### Task 8: Trang Nội dung, Unit và bài, xem trước

**Tệp:**
- Tạo: `apps/admin/src/content/` gồm `ContentListPage.tsx`, `ItemEditor.tsx` (mẫu theo `kind`), `UnitLessonPage.tsx`, `LessonPreview.tsx`, `api.ts`, test cạnh từng tệp
- Sửa: `apps/admin/src/App.tsx` (thêm mục điều hướng "Nội dung", "Unit và bài", hiện theo vai trò từ `/admin/v1/session`), `apps/admin/src/i18n.tsx`, `apps/admin/package.json` (thêm `@vietlearning/exercises`, `@vietlearning/content`)

**Giao diện:**
- `ItemEditor`:
  - một mẫu cho mỗi `kind` có trình sửa (`unit`, `word`, `sentence`, `letter`, `rime`, `syllable`, `media`);
  - các loại còn lại hiện JSON chỉ đọc kèm dòng "Sửa bằng nhập JSON";
  - kiểm bằng `schemaFor(kind)` ngay khi gõ, hiện lỗi cạnh ô;
  - ô trỏ tới mục khác là ô tìm (gọi `GET /items?kind=&q=`), không phải ô gõ mã tự do;
  - nút Lưu, Gửi duyệt, Duyệt, Trả về, hiện theo vai trò và trạng thái;
  - nhãn "AI soạn" khi `origin === 'import:ai'` và chưa duyệt.
- `UnitLessonPage`:
  - kéo thả hoặc nút lên/xuống để xếp unit, bài, bài tập. Xếp unit = `PUT /items/vi-a1` (mục `course`, đổi `unitIds`); xếp bài và bài tập = sửa mục `unit`;
  - thêm bài tập = chọn `type` trong danh sách `ExerciseRef['type']`, rồi chọn nội dung bằng ô tìm.
- `LessonPreview`:
  - dựng một `ContentBundle` từ bản đang sửa (gộp với bản đã duyệt), gọi `setContentSource` trong trang quản trị, rồi chạy `buildItem` và `ExerciseView` của `@vietlearning/exercises` cho từng bài tập;
  - đóng xem trước thì trả lại nguồn cũ.

- [x] **Bước 1: test đỏ** (Vitest + Testing Library, mock `api.ts`):
  - editor không thấy nút "Duyệt";
  - gõ `vi` rỗng ở mẫu từ → nút Lưu bị khóa, có lỗi hiện ra;
  - ô chọn tranh chỉ nhận mục chọn từ danh sách tìm;
  - xem trước một bài `pick` hiện đúng chữ của từ đang sửa (bản nháp), không phải bản đã duyệt.
- [x] **Bước 2:** `pnpm --filter @vietlearning/admin test` → FAIL.
- [x] **Bước 3:** cài đặt theo `docs/thiet-ke/NGUYEN-TAC-UI-UX.md`, bố cục máy tính.
- [x] **Bước 4:** PASS. `pnpm --filter @vietlearning/admin build` xanh. (Worktree `codex-queue-wave1`, 12/12/2026: e2e admin đạt 5/5 sau khi cài lại `node_modules` bằng pnpm 12.9.1 ghim trong repo; ảnh tại `docs/anh-soan-bai/t8/`.)
- [ ] **Bước 5:** commit `feat(admin): trang soạn nội dung, xếp bài, xem trước`.

### Task 9: Trang Phát hành + lịch sử + quay lại

**Tệp:**
- Sửa: `apps/gateway/src/routes/admin/content.ts`, `packages/contracts/src/api/content.ts`, `apps/admin/src/content/`
- Tạo: `apps/admin/src/content/PublishPage.tsx` + test
- Test thêm vào `apps/gateway/test/admin-content.test.mjs`

**Giao diện:**
- `GET /admin/v1/content/release/preview` (reviewer):
  - chạy toàn bộ bước kiểm của `publish` mà không ghi gì;
  - trả `{ changedUnits, added, deprecated, excluded, errors }` so với bản mới nhất.
- `POST /admin/v1/content/release` (reviewer): gọi `publish`. Có `errors` thì 422. Ghi audit `content.publish`.
- `GET /admin/v1/content/releases` (reviewer): lịch sử.
- `POST /admin/v1/content/releases/:version/rollback` (**owner**): ghi audit `content.rollback`.
- `PublishPage`: danh sách thay đổi, lỗi chặn (bấm vào thì mở mục), nút Phát hành (khóa khi có lỗi), lịch sử, nút Quay lại (chỉ owner).

- [ ] **Bước 1: test đỏ:**
  - editor gọi `POST /release` → 403;
  - reviewer gọi `rollback` → 403; owner → 200;
  - `preview` không thêm dòng `content_releases`;
  - UI: có `errors` thì nút Phát hành bị khóa.
- [ ] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt.
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(admin): trang phát hành và quay lại bản cũ`.

**Kiểm đợt 2:** e2e `apps/admin/e2e/content.spec.ts`. Kịch bản: editor tạo từ, gửi duyệt; reviewer khác duyệt, phát hành; mở app web (`apps/host-shell`, Gateway thật PGlite) thấy từ mới ở lần mở bài kế tiếp. Đây là e2e spec mục 5.10. `kiem-truoc-khi-gop` + `kien-truc` xem lại (quyền), rồi mới gộp.

---

## Đợt 3: kho tệp R2, tranh và âm thanh

### Task 10: BlobStore: vùng `content/`, `exists`, ruột `r2`, `/audio` và `/media` đọc qua BlobStore

**Tệp:**
- Sửa: `apps/gateway/src/services/blob/BlobStore.ts`, `fsBlobStore.ts`, `index.ts`, `apps/gateway/src/routes/audio.ts`, route `/media` của dự án 3, `apps/gateway/src/routes/feedback.ts` (chỗ gọi `totalBytes`), `apps/gateway/src/config.ts`, `apps/gateway/.env.example`
- Tạo: `apps/gateway/src/services/blob/r2BlobStore.ts`
- Test: `apps/gateway/test/blob-store.test.mjs` (thêm ca), `apps/gateway/test/content-blob-isolation.test.mjs`, `apps/gateway/test/r2-blob-store.test.mjs` (giả S3 bằng `aws-sdk-client-mock` (MIT), hoặc một máy chủ HTTP nhỏ trong test)

**Giao diện:**
- `BlobStore` thêm:
  - `exists(key): Promise<boolean>`;
  - `totalBytes(prefix?: string)`: có `prefix` thì chỉ tính khóa bắt đầu bằng nó.
- Chỗ áp trần góp ý (`feedback.ts`) gọi `totalBytes('feedback/')`.
  - Đánh đổi: trần góp ý không còn tính tệp chat, nhưng chat đã có trần riêng `CHAT_BLOB_TOTAL_CAP_MB`.
- Thêm biến:
  - `CONTENT_BLOB_CAP_MB` (mặc định 2000);
  - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`;
  - `BLOB_PROVIDER=r2` mà thiếu biến nào thì báo lỗi cấu hình lúc khởi động.
- `R2BlobStore`:
  - S3 client với `endpoint: https://<account>.r2.cloudflarestorage.com`, `region: 'auto'`;
  - `put` dùng `Upload` của `@aws-sdk/lib-storage`, đếm byte, vượt `maxBytes` thì hủy và xóa;
  - `get` hỗ trợ `range`;
  - `totalBytes(prefix)` duyệt `ListObjectsV2`.
- Quy tắc vùng:
  - `jobs/feedbackPurge`, `services/chat/attachments`, `drainBlobDeletions` chỉ được xóa khóa bắt đầu bằng `feedback/` hoặc `chat/`;
  - thêm một hàm kiểm dùng chung `assertPurgeable(key)`, ném lỗi nếu khóa nằm trong `content/`.
- `/audio/:file` và `/audio/packs/:file`:
  - đọc `content/audio/<sha>.wav` và `content/audio/packs/<file>` qua BlobStore;
  - không có thì rơi về `FileAudioStore` như cũ (để dev chưa seed vẫn chạy);
  - URL và header giữ nguyên.
- `/media` làm tương tự với `content/media/`.

- [x] **Bước 1: test đỏ:**
  - `exists` đúng cho cả `fs` và `r2` (giả);
  - `totalBytes('content/')` không cộng tệp `feedback/`;
  - chạy `runFeedbackPurge` và dọn chat trên kho có tệp `content/...` → tệp `content/` còn nguyên;
  - `assertPurgeable('content/x')` ném lỗi;
  - `GET /audio/<sha>.wav` trả tệp từ BlobStore khi có, từ `FileAudioStore` khi không;
  - `BLOB_PROVIDER=r2` thiếu `R2_BUCKET` → lỗi cấu hình.
- [x] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt. Cài `@aws-sdk/client-s3`, `@aws-sdk/lib-storage` (kiểm giấy phép Apache-2.0) vào `apps/gateway`.
  - Mã và lockfile đã có. Môi trường hiện tại chặn tải SDK và mở khóa kho pnpm. Còn bước cài dependency trên máy có quyền truy cập npm registry.
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(gateway): ruột r2, vùng content tách khỏi việc dọn tệp`.

### Task 11: Tranh: thư viện Fluent + tải ảnh lên

**Tệp:**
- Tạo: `apps/gateway/src/services/content/images.ts`, `tools/media/fluent-index.mjs` (sinh `apps/gateway/data/fluent-index.json` từ repo fluentui-emoji: tên thư mục, từ khóa, đường tệp SVG "Flat"; commit tệp kết quả), `apps/admin/src/content/MediaPicker.tsx` + test
- Sửa: `apps/gateway/src/routes/admin/content.ts`, `packages/contracts/src/api/content.ts`
- Test: `apps/gateway/test/admin-content-media.test.mjs`

**Giao diện:**
- `GET /admin/v1/content/fluent?q=` (editor): tìm trong `fluent-index.json`, tối đa 50 kết quả.
- `POST /admin/v1/content/media/fluent` `{ fluentName, altVi, altEn }` (editor):
  - máy chủ lấy SVG Flat từ bản đã nạp sẵn: `tools/media/fluent-index.mjs` tải về `apps/gateway/data/fluent/` lúc chạy công cụ, hoặc lấy lúc phát hành nếu dự án 3 đã có thư mục chung, dùng lại đường đó;
  - lưu `content/media/<sha>.svg`, tạo mục `media` `draft` với `file: '<sha>.svg'`, `source: 'fluent'`, `license: 'MIT'`, `credit: 'Microsoft Fluent Emoji'`.
- `POST /admin/v1/content/media/upload` (multipart: tệp + `altVi`, `altEn`, `license`, `credit` bắt buộc):
  - nhận PNG/JPG/WebP theo magic bytes (dùng lại `sniffMedia` của `services/feedback/fileSniff.ts` nếu hợp; không thì viết `sniffImage` riêng), ≤ 5 MB;
  - `sharp(buf).rotate().resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 })`; mặc định `sharp` không giữ metadata, không gọi `.withMetadata()`;
  - lưu `content/media/<sha>.webp`, tạo mục `media` `draft`, `file: '<sha>.webp'`, `source: 'other'`;
  - SVG hay loại khác → 415.
- Gói tranh theo unit (`/media/packs/<unit>.json`, của dự án 3): sinh lúc `publish` **chỉ từ `doc.file` của các mục tranh đã duyệt**, ghi vào `content/media/packs/`. Mục tranh không có `file` là lỗi chặn phát hành (`missing_file`).
- `MediaPicker`: hai tab "Thư viện" / "Tải lên"; tab tải lên bắt nhập nguồn và giấy phép.

- [x] **Bước 1: test đỏ:**
  - tải PNG 2000×1000 → tệp lưu là WebP, cạnh dài 256;
  - tải tệp có đuôi `.png` nhưng thân là SVG → 415;
  - thiếu `license` → 422;
  - `fluent?q=cow` có kết quả;
  - tải ảnh lên → **khởi động lại Gateway** trên cùng DB và kho tệp → duyệt → publish → `/media/packs/<unit>.json` trỏ mã tranh tới đúng `<sha>.webp`, và `GET /media/<sha>.webp` trả đúng các byte đã lưu;
  - publish sau khi duyệt mục tranh → `/media/packs/<unit>.json` chứa nó.
- [x] **Bước 2:** FAIL.
- [x] **Bước 3:** cài đặt. Cài `sharp` vào `apps/gateway`.
- [x] **Bước 4:** PASS. (Worktree `codex-t11`, 12/12/2026: gateway 798 đạt/0 hỏng, admin 28/28, e2e admin 7/7 gồm ca tranh mới + axe 0; ảnh tại `docs/anh-soan-bai/t11/`. Dừng ở size-limit: mở Tin nhắn lần đầu 57,84/57,8 kB gzip, vượt 39 B — giữ trần chờ chủ dự án quyết.)
- [ ] **Bước 5:** commit `feat(content): chọn tranh Fluent, tải ảnh lên`.

### Task 12: Âm thanh: thu âm, tải lên, duyệt, gói âm thanh khi phát hành

*Quyết định của người viết kế hoạch:* **chuyển sang WAV ở trình duyệt**, không ở máy chủ. Trang quản trị giải mã tệp (MP3/M4A/OGG/WebM) hoặc bản thu bằng `AudioContext.decodeAudioData`, đổi về mono 24 kHz PCM16 rồi gửi WAV. Máy chủ chỉ nhận WAV. Lý do: các bản dựng `ffmpeg` sẵn có phần lớn theo GPL, không dùng được. Kết quả cho app không đổi so với spec: tệp vẫn là WAV.

**Tệp:**
- Tạo: `apps/admin/src/content/audio/encodeWav.ts`, `apps/admin/src/content/audio/AudioPanel.tsx` (+ test), `apps/gateway/src/services/content/audio.ts`
- Sửa: `apps/gateway/src/routes/admin/content.ts`, `apps/gateway/src/services/content/publish.ts`, `packages/contracts/src/api/content.ts`
- Test: `apps/gateway/test/admin-content-audio.test.mjs`

**Giao diện:**
- `encodeWav(buffer: AudioBuffer, sampleRate = 24000): Blob`: trộn về mono, lấy mẫu lại bằng `OfflineAudioContext`, ghi header RIFF PCM16.
- `GET /admin/v1/content/audio?text=&dialect=` (editor): các bản ghi của văn bản đó.
- `POST /admin/v1/content/audio` (multipart: `text`, `dialect`, `origin: 'upload'|'record'`, tệp WAV) (editor):
  - kiểm `RIFF....WAVE`, PCM, thời lượng ≤ 15 s tính từ header, ≤ 5 MB;
  - `text` chuẩn hóa NFC;
  - lưu `content/audio/<sha256 của tệp>.wav`, dòng `content_audio` `in_review`.
- `POST /admin/v1/content/audio/:id/approve|reject` (reviewer): quy tắc không tự duyệt như Task 7. Duyệt thì bản `approved` cũ cùng `(text, dialect)` → `superseded`.
- `POST /admin/v1/content/audio/queue` `{ texts: string[], dialect }` (editor): tạo việc `content_jobs` `kind: 'tts'` cho trạm (Task 14).
- `publish` sinh gói âm thanh:
  - với mỗi unit và miền, tính `speakableTexts(unitId, dialect)` trên bundle mới;
  - văn bản nào có `content_audio` `approved` thì ghi vào `content/audio/packs/<unit>-<dialect>.json`, cùng khuôn `{ text → key }` như gói hiện có (đọc `apps/gateway/src/services/tts/prebuild.ts` để lấy đúng khuôn);
  - unit Nhập môn chỉ có `north` (dự án 3, `packDialect`);
  - ghi toàn bộ ánh xạ vừa sinh vào `content_releases.audioMap` của bản đó. `rollback` (Task 4) ghi lại các gói âm thanh từ `audioMap` đã lưu. Tệp `.wav` cũ vẫn còn trong `content/audio/` vì khóa theo băm, không bao giờ bị xóa.
- `AudioPanel`: theo từng mục và từng miền: nghe, thu (MediaRecorder), tải tệp, "Đưa vào hàng chờ trạm"; người duyệt nghe rồi duyệt.

- [x] **Bước 1: test đỏ:**
  - `encodeWav` (Vitest, dựng `AudioBuffer` giả 1 s 48 kHz stereo) → header có `sampleRate` 24000, 1 kênh, dài ≈ 48 044 byte;
  - Gateway nhận tệp MP3 → 415; WAV 20 s → 422 `too_long`;
  - tác giả duyệt bản của chính mình → 403;
  - hai mục cùng chữ "cá", cùng `north` → gói chỉ có một khóa cho "cá";
  - publish sau khi duyệt → `/audio/packs/u1-north.json` trỏ tới khóa mới, `GET /audio/<khóa>.wav` trả 200;
  - thay bản ghi "cá" (khóa A → khóa B), duyệt, publish (bản N) → `rollback` về bản N−1 → `/audio/packs/u1-north.json` lại trỏ "cá" tới khóa A, và `GET /audio/<A>.wav` vẫn trả 200.
- [x] **Bước 2:** FAIL.
- [x] **Bước 3:** cài đặt.
- [x] **Bước 4:** PASS. (12/12/2026, worktree `codex-t12`: build 22/22, admin e2e 7/7 + axe 0, ảnh tại `docs/anh-soan-bai/t12/`; size-limit “Mở Tin nhắn lần đầu” đo 57,86/57,8 kB vượt 62 B — chờ chủ dự án duyệt nới trần, xem `docs/cuoi-du-an-checklist.md` mục Task 12.)
- [ ] **Bước 5:** commit `feat(content): thu và tải âm thanh, duyệt, gói âm thanh khi phát hành`.

---

## Đợt 4: nhập tệp

### Task 13: Đường ống nhập: bảng tính, CSV, JSON, zip

**Tệp:**
- Tạo:
  - `apps/gateway/src/services/content/import/` gồm `types.ts`, `xlsx.ts`, `csv.ts`, `json.ts`, `zip.ts`, `pipeline.ts`, `templates.ts`;
  - `apps/gateway/src/jobs/contentJobs.ts` (theo mẫu `jobs/feedbackPurge.ts`: hẹn giờ có `unref`, tắt khi `NODE_ENV=test`);
  - `apps/admin/src/content/ImportPage.tsx` + test.
- Sửa: `apps/gateway/src/routes/admin/content.ts`, `packages/contracts/src/api/content.ts`, `apps/gateway/src/app.ts` (khởi động job)
- Test: `apps/gateway/test/content-import.test.mjs`, kèm tệp mẫu trong `apps/gateway/test/fixtures/import/`

**Giao diện:**
- `interface ImportReader { formats: string[]; read(file: { name: string; bytes: Buffer }): Promise<RawRow[] | RawBundle> }`: mẫu Strategy, mỗi định dạng một bộ đọc.
- `runImport(db, blob, job): Promise<ImportResult>`: hàm thuần lần lượt **đọc → chuẩn hóa → kiểm → so khác biệt**.
  - Chuẩn hóa: mọi chuỗi `normalize('NFC')`, cắt khoảng trắng hai đầu.
  - Kiểm:
    - dòng có `id` (sửa mục có sẵn): ghép với `doc` đã có, kiểm bằng `schemaFor`;
    - dòng không có `id` (mục mới): kiểm bằng `draftSchemaFor`, gán mã tạm `new:<số dòng>`;
    - rồi chạy `collectRefs`. Tham chiếu được trỏ tới mục mới trong cùng lần nhập bằng mã tạm.
  - Khi `accept`: cấp mã thật bằng `allocateId` cho từng mục mới, thay mọi mã tạm `new:*` trong các mục cùng lần nhập, đặt `reviewed: false`, rồi kiểm lại bằng `schemaFor` trước khi ghi. Lỗi ở bước này thì không ghi dòng nào (một giao dịch).
  - `ImportResult = { added: Draft[], changed: { id, before, after }[], errors: { row: number, column?: string, message: string }[] }`.
- Mẫu cột cố định (`templates.ts`):
  - từ: `id, vi, en, note, noteEn, image, imageFile, audioFile`;
  - câu: `id, tokens, accepted, en`, trong đó `tokens` cách nhau bởi `|`, `accepted` là các dãy chỉ số cách nhau bởi `;`;
  - chữ cái, vần, tiếng: đúng tên trường schema của dự án 3.
  - `GET /admin/v1/content/import/template/:kind.(xlsx|csv)` trả tệp mẫu có hàng ví dụ.
- CSV:
  - bỏ BOM;
  - tự nhận `,` hoặc `;` bằng `papaparse` (`delimiter: ''`);
  - chỉ nhận UTF-8. Gặp ký tự thay thế `�` thì báo lỗi "lưu lại dạng CSV UTF-8".
- Zip:
  - `yauzl` đọc từng mục;
  - chặn tên chứa `..`, bắt đầu bằng `/` hoặc có ký tự ổ đĩa;
  - đếm byte giải nén thật, không tin header; vượt giới hạn ở `limits.ts` thì dừng;
  - `imageFile`/`audioFile` trỏ tệp trong `images/`, `audio/`, đi qua cùng xử lý của Task 11/12 (ảnh → WebP; âm thanh: chỉ nhận WAV trong zip, ghi rõ trong mẫu).
- Dòng có `id` trùng mục có sẵn = sửa, tạo bản `draft` mới. Không có `id` = mục mới, mã được cấp khi bấm nhận.
- Route:
  - `POST /admin/v1/content/import` (multipart, editor): tạo `content_jobs` `queued`, trả `jobId`;
  - `GET /admin/v1/content/import/:jobId`: trạng thái + `ImportResult` khi `ready`;
  - `POST /admin/v1/content/import/:jobId/accept` `{ rows: number[] }`: ghi các dòng chọn thành `draft`, `origin: 'import:<định dạng>'`, job → `accepted`.
- Job: nhận việc bằng `UPDATE … SET status='running', lockedBy, lockedUntil = now()+5 phút WHERE status='queued' OR (status='running' AND lockedUntil < now())` để không làm trùng và tự nhặt lại việc treo.
- `ImportPage`: tải tệp, chờ (hỏi trạng thái mỗi 2 s), bảng khác biệt có ô chọn từng dòng, lỗi từng dòng, nút "Nhận vào nháp", link tải tệp mẫu, dòng nhắc bản quyền.

- [ ] **Bước 1: test đỏ:**
  - `words.xlsx` mẫu 3 dòng (1 dòng sai thiếu `vi`) → `added.length === 2`, `errors[0].row === 3`;
  - **Điểm cần soi 4:** CSV có BOM, dấu `;`, chữ NFD "cà" → mục có `vi === 'cà'.normalize('NFC')`;
  - CSV Windows-1258 → lỗi "UTF-8";
  - zip có `../evil.txt` → job `failed`, không ghi gì;
  - zip giải nén vượt 200 MB (fixture sinh trong test bằng tệp nén lặp) → `failed`;
  - JSON của cả `u1` xuất ra rồi nhập lại → `added` rỗng, `changed` rỗng;
  - `accept` → mọi mục là `draft`, không có dòng `content_releases` mới;
  - tệp mẫu `words.xlsx` tải từ `GET …/template/word.xlsx`, điền một dòng mới để trống `id` và không có cột `reviewed` → `added.length === 1`, không có lỗi; sau `accept` mục có mã `w<n>` thật và `reviewed === false`;
  - zip có một tiếng mới (không `id`) trỏ tới một tranh mới (không `id`) trong cùng tệp → sau `accept`, `syllable.image` là mã `m<n>` thật của tranh đó;
  - 1 001 dòng → lỗi giới hạn.
- [ ] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt. Cài `exceljs`, `papaparse`, `yauzl` (kiểm giấy phép).
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(content): nhập bảng tính, CSV, JSON, zip vào bản nháp`.

### Task 13b: Xuất JSON

**Tệp:** `apps/gateway/src/routes/admin/content.ts`, nút "Xuất" trong `UnitLessonPage.tsx`, test thêm vào `content-import.test.mjs`

- `GET /admin/v1/content/export?unit=<id>|all&state=approved|current` (editor): trả JSON qua `ContentBundleSchema` (hoặc `UnitPackSchema` khi có `unit`).
- [ ] Test: xuất `u1` qua `UnitPackSchema`. Phép khứ hồi đã kiểm ở Task 13.
- [ ] Commit `feat(content): xuất JSON theo unit`.

---

## Đợt 5: trạm dựng âm thanh

### Task 14: Mã trạm, API trạm, tiến trình `tools/tts-worker`

**Tệp:**
- Tạo: `apps/gateway/src/routes/stationTts.ts` (tiền tố `/v1/station`), `apps/gateway/src/services/content/stations.ts`, `apps/admin/src/content/StationsPage.tsx` + test, `tools/tts-worker/worker.py`, `tools/tts-worker/README.md`
- Sửa: `apps/gateway/src/routes/admin/content.ts`, `packages/contracts/src/api/content.ts`
- Test: `apps/gateway/test/tts-station.test.mjs`

**Giao diện:**
- Quản trị (**owner**):
  - `POST /admin/v1/content/stations` `{ name }`: trả mã trạm **một lần**, dạng `bct_st_` + 32 byte ngẫu nhiên base64url. Lưu sha256 của mã.
  - `GET /admin/v1/content/stations`.
  - `POST /admin/v1/content/stations/:id/revoke`.
  - Ghi audit `content.station_create|revoke`.
- Trạm (`Authorization: Bearer <mã trạm>`; không dùng token người dùng, không qua `requireAdmin`):
  - `POST /v1/station/jobs/claim` → `{ job: { id, text, dialect } } | { job: null }`. Nhận việc theo cách khóa của Task 13, khóa 10 phút.
  - `POST /v1/station/jobs/:id/result` (multipart: WAV + `wer: number`, `needsHuman: boolean`): kiểm WAV như Task 12, ghi `content_audio` `in_review`, `origin: 'worker'`; job → `ready`.
  - Mã thu hồi hay sai → 401. Rate limit theo trạm 120/phút.
- `worker.py`:
  - đọc `BECUTIT_GATEWAY_URL`, `BECUTIT_STATION_TOKEN` từ môi trường;
  - vòng lặp claim → dựng bằng VieNeu-TTS → kiểm bằng faster-whisper, dùng lại mã của `tools/tts-local/server.py` và skill `.claude/skills/dung-am-thanh` → gửi kết quả;
  - không có việc thì ngủ 30 s;
  - tiếng đơn (một âm tiết) và miền `central` luôn gửi `needsHuman: true`;
  - không ghi mã trạm vào log.
- Âm thanh Nhập môn: `queue` (Task 12) từ chối `dialect !== 'north'` cho văn bản chỉ thuộc unit `group: 'intro'`.

- [x] **Bước 1: test đỏ:** (thêm: giới hạn 120/phút theo trạm, trạm khác nộp kết quả bị 403, WAV hỏng 415, tiếng đơn/miền Trung luôn `needsHuman` ở máy chủ, Nhập môn chỉ nhận giọng Bắc khi đưa vào hàng chờ)
  - mã đã thu hồi → claim 401;
  - hai lần claim song song → hai việc khác nhau hoặc một `null`, không trùng;
  - kết quả gửi lên → `content_audio.status === 'in_review'`;
  - mã trạm gọi `/admin/v1/content/items` → 401;
  - DB chỉ có băm, không có mã gốc.
- [x] **Bước 2:** FAIL (404: chưa có route trạm).
- [ ] **Bước 3:** cài đặt xong (kèm trang Trạm của quản trị, chỉ owner). Chạy thử `worker.py` thật trên máy nhóm với Gateway dev **chưa chạy được trên máy làm task này** (chưa tải VieNeu-TTS/faster-whisper) — đã kiểm logic thuần của worker (WER, `needsHuman`, thân multipart) bằng Python với engine giả; phần chạy thật ghi ở `docs/cuoi-du-an-checklist.md` mục Task 14.
- [x] **Bước 4:** PASS. (13/12/2026, worktree `codex-t14`: build 22/22, Gateway 809 đạt/0 hỏng + 10 bỏ qua cần Postgres thật, admin 36/36, contracts 88/88, api-client 161/161, `lint:boundaries` sạch, e2e admin 11/11 + axe 0, ảnh tại `docs/anh-soan-bai/t14/`; size-limit đạt nhờ tách schema trạm ra subpath `content-station` — “Mở Tin nhắn lần đầu” 58,02/58,2 kB.)
- [ ] **Bước 5:** commit `feat(content): trạm dựng âm thanh với mã trạm thu hồi được`.
- [x] **Làm lại theo yêu cầu người dùng (13/12/2026, nhánh `claude/cutit-task-14-16-btaph4`):** bỏ cơ chế máy ngoài và mã trạm khỏi giao diện. Trong trang soạn có nút **Tạo âm thanh**: `POST /admin/v1/content/audio/synthesize` `{ text, dialect }` (editor/reviewer, 20 lượt/phút theo IP) gọi `TtsProvider` của Gateway (`TTS_PROVIDER`, tạm chọn `gemini`, đổi được bằng cấu hình), ra bản `in_review` nguồn `worker`, tiếng đơn và miền Trung luôn `needsHuman`; chưa bật TTS thì 503 `tts_unavailable`. Ai muốn âm thanh riêng thì thu âm hoặc tải tệp như Task 12. Trang Trạm và nút “Đưa vào hàng chờ trạm” đã gỡ khỏi quản trị; API trạm, bảng `tts_stations`, migration 0015 và `tools/tts-worker` **để nguyên, không còn đường dùng** (gỡ hẳn khi người dùng đồng ý).

---

## Đợt 6: nhập bằng AI

### Task 15: Nhập `.docx`, `.pdf`, văn bản dán qua LLM

Viết và test được ngay với LLM giả. **Chỉ bật ở môi trường thật khi người dùng đã chọn nhà cung cấp** (biến `CONTENT_AI_IMPORT_ENABLED`, mặc định `false`).

**Tệp:**
- Tạo: `apps/gateway/src/services/content/import/docx.ts`, `pdf.ts`, `text.ts`, `ai.ts`; prompt mới trong `packages/prompts` (theo cách đánh phiên bản có sẵn ở đó, tên `content-import`, `v1`)
- Sửa: `packages/contracts/src/api/content.ts` (`ImportProposalSchema`), `pipeline.ts` của Task 13, `ImportPage.tsx` (thêm ô dán văn bản), `apps/gateway/src/config.ts`, `.env.example`
- Test: `apps/gateway/test/content-import-ai.test.mjs`

**Giao diện:**
- `ImportProposalSchema`: `{ items: { kind: ContentKind, id?: string, doc: unknown }[], lessons?: { unitId?: string, title: string, exercises: unknown[] }[] }`.
  - `doc` và `exercises` sau đó được kiểm lại bằng `schemaFor` / `ExerciseRefSchema` trong bước kiểm chung.
- Trích chữ: `mammoth.extractRawText` cho `.docx`, `unpdf` `extractText` cho `.pdf`. Văn bản dán dùng nguyên.
  - Dài hơn 50 000 ký tự thì chia theo đoạn, mỗi đoạn một lần gọi.
- Gọi LLM qua lớp trừu tượng có sẵn của Gateway (cùng cách `services/ai/tasks.ts` gọi `llm`, có quota/pipeline). Không gọi tên hãng.
  - Đầu ra qua `ImportProposalSchema`. Sai thì job `failed` với `error: 'ai_invalid_output'`, không ghi mục nào.
- Mục từ AI: `origin: 'import:ai'`, luôn là `draft`.

- [x] **Bước 1: test đỏ:**
  - LLM giả trả JSON đúng → `added` có mục, chưa có mục nào được ghi trước khi `accept`;
  - LLM giả trả chữ thường hoặc JSON sai khuôn → `failed`, DB không đổi;
  - `.docx` mẫu → chữ trích có đúng đoạn văn của tệp;
  - `CONTENT_AI_IMPORT_ENABLED=false` → nhập `.docx` trả 503 `ai_import_disabled`.
- [x] **Bước 2:** FAIL.
- [x] **Bước 3:** cài đặt. Cài `mammoth`, `unpdf`. Trang Nhập hàng loạt nhận `.docx/.pdf/.txt` và có ô dán văn bản (gửi thành `van-ban-dan.txt`).
- [x] **Bước 4:** PASS (`content-import-ai.test.mjs` 6/6 với LLM giả, admin vitest, e2e giả lập Gateway).
- [x] **Bước 5:** commit `feat(content): nhập tài liệu Word/PDF/văn bản qua AI vào bản nháp (Gateway)` và phần giao diện.
- Lệch kế hoạch: gọi `llm.generateJson` trực tiếp, **không qua quota người học** (giới hạn 6 đoạn × 50 000 ký tự mỗi tài liệu); schema thêm `ref` (tham chiếu mục mới trong cùng đề xuất) và `titleEn` cho bài.

---

## Task 16: Kiểm cuối

- [x] `pnpm build && pnpm test && pnpm lint:boundaries` xanh (PR #165, CI 2026-12-13; Gateway 819 đạt/0 hỏng/10 bỏ qua cần Postgres thật). `pnpm --filter @vietlearning/host-shell size` trong ngân sách.
- [x] e2e: `apps/admin/e2e/content.spec.ts` (đợt 2) và `apps/host-shell` e2e (Gateway thật PGlite) xanh, axe không lỗi mới ở trang quản trị.
- [x] `/security-review` trên nhánh (2026-12-13, PR #165: không có lỗ hổng mới; ghi chú: AI có thể đề xuất `id` trùng mục có sẵn, vẫn phải qua xem trước, nhận nháp và duyệt), chú ý: tải tệp, zip, mã trạm, quyền từng route, nội dung AI.
- [ ] Skill `thu-tren-emulator`: APK mở offline lần đầu học được (bản mang sẵn). Có mạng thì tải gói. Phát hành một từ mới thì app thấy nó ở bài kế tiếp.
- [ ] `kien-truc` xem lại DB, auth, kho tệp. Skill `kiem-truoc-khi-gop` trước mỗi lần gộp.
- [ ] Ghi báo cáo giai đoạn theo mẫu `AGENTS.md` vào nhật ký.
