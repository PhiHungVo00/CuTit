# Học từ đầu như lớp 1, có hình: kế hoạch thực hiện

> **Cho agent thực thi (dự kiến Codex):** làm lần lượt từng task, mỗi task theo TDD (test đỏ trước, rồi code, rồi test xanh, rồi commit). Đánh dấu `- [ ]` khi xong. Không cần đọc cuộc trò chuyện đã sinh ra kế hoạch này; chỉ cần kế hoạch + spec + `AGENTS.md`. Mỗi task xong thì ghi một dòng vào `docs/NHAT_KY_CHUYEN_DOI_MOBILE.md` mục 3 (làm gì, tệp nào, kiểm bằng lệnh gì).

**Mục tiêu:** thêm phần "Nhập môn" (5 unit `u0a`–`u0e`: chữ cái, thanh, phụ âm, vần, ghép tiếng) có tranh và âm thanh vào đầu lộ trình, và thêm "thẻ dạy trước khi hỏi" cho mọi bài.

**Kiến trúc:** giữ mô hình "thực thể + bài tập trỏ tới thực thể bằng mã" của `packages/content`. Khuôn dữ liệu có thêm schema Zod ở subpath mới `@vietlearning/contracts/course`, dùng để kiểm mọi JSON khóa học (trong test của `packages/contracts`, vốn đã có `@vietlearning/content` trong `devDependencies`), và sau này để kiểm tệp nhập ở dự án 5. **`packages/content` không phụ thuộc `contracts`** (tránh vòng phụ thuộc: `contracts` → `content` đã có), nên các kiểu TypeScript trong `course.ts` vẫn viết tay và phải sửa cùng lúc với schema; test schema bắt chỗ lệch ở dữ liệu thật. Zod không vào bundle lúc chạy. Thêm 4 dạng bài (`teach`, `pickImage`, `listenPick`, `assemble`), một kho tranh tải theo unit (giống gói âm thanh), và quy tắc bỏ qua Nhập môn tính lúc chạy.

**Công nghệ:** TypeScript, React 18, Vite, Zod, Vitest + Testing Library, Playwright (e2e, axe), size-limit, Fastify (Gateway), pnpm + Turborepo.

**Spec:** `docs/superpowers/specs/2026-12-03-hoc-tu-dau-co-hinh-design.md` (đọc trước khi bắt đầu).

## Ràng buộc chung

- 7 nguyên tắc trong `AGENTS.md`; không import chéo MFE (`pnpm lint:boundaries` phải xanh).
- Mọi chữ giao diện có cả `vi` và `en` qua `defineMessages` trong `i18n.ts` của package hoặc MFE đó. Nội dung học giữ tiếng Việt.
- Không thêm thuật toán ngoài A1–A8. Bài `assemble` chấm bằng so **mã** mảnh, không tự ráp chữ hay đặt dấu.
- Tranh **không** nằm trong bundle. `pnpm --filter @vietlearning/host-shell size` không được tăng gói đầu.
- Nội dung mới mang `reviewed: false`. Nội dung chưa duyệt chỉ hiện ở bản dev hoặc khi bật khóa nháp (theo cách `draftsEnabled()` trong `apps/mfe-path/src/path/visibility.ts`).
- Không đổi tên cache âm thanh `becutit-audio-v1`.
- Fluent Emoji: giấy phép MIT, ghi nguồn trong `packages/content/src/data/course/media.json` (trường `credit`/`license`) và `docs/thiet-ke/NGUON-TRANH.md`.
- Âm thanh Nhập môn chỉ có giọng Bắc (`north`), kể cả khi người học chọn miền khác.
- Mỗi task kết thúc với `pnpm build && pnpm test` xanh cho các package đã sửa.

## Điểm cần soi (không task nào tự nhiên kiểm, nên đã gắn test vào task sở hữu)

1. Người học cũ có tiến độ ở unit 1–3 mở bản mới: "Học tiếp" vẫn chỉ đúng bài cũ, không nhảy về Nhập môn (Task 7).
2. Tiếng không có tranh, hoặc chưa tải được gói tranh lúc offline: thẻ dạy vẫn hiện chữ + nút nghe + nghĩa; `pickImage` của tiếng đó được thay bằng `listenPick` (Task 3, Task 4).
3. Bài có thẻ dạy: thẻ không bị tính vào độ chính xác, XP, thẻ ôn SM-2, "lỗi gần đây", và không quay lại cuối phiên (Task 5).
4. Người học chọn miền Nam mở bài Nhập môn: âm thanh tải gói `u0a-north`, không gọi gói `u0a-south` rồi rơi về giọng máy (Task 8).
5. Bài kiểm tra vượt của một đợt chỉ đánh dấu đợt đó, không đánh dấu cả Nhập môn (Task 7).

---

### Task 1: Schema Zod cho khuôn khóa học

**Tệp:**
- Tạo: `packages/contracts/src/course/schema.ts`, `packages/contracts/src/course/index.ts`
- Sửa: `packages/contracts/package.json` (thêm export `"./course"` theo mẫu `"./api"`), `packages/content/src/course/course.ts` (thêm 4 loại ref mới, `CourseWord.image?`, `Unit.group?` vào kiểu viết tay, **khớp đúng** schema). **Không** thêm `contracts` vào phụ thuộc của `content`.
- Test: `packages/contracts/test/course-schema.test.mjs` (`node --test` chạy trên `dist`, như các test `.mjs` hiện có; import `@vietlearning/contracts/course` và `@vietlearning/content`)

**Giao diện:**
- Tạo (export từ `@vietlearning/contracts/course`): `ToneIdSchema`, `ExerciseRefSchema`, `CourseWordSchema`, `LessonSchema`, `UnitSchema`, `CourseSchema`, `LetterSchema`, `RimeSchema`, `SyllableSchema`, `MediaAssetSchema`, cùng các kiểu `z.infer` tương ứng: `ExerciseRef`, `CourseWord`, `Lesson`, `Unit`, `Course`, `Letter`, `Rime`, `Syllable`, `MediaAsset`, `TeachTarget`.
- Nội dung schema:
  - `ExerciseRefSchema` = `z.discriminatedUnion('type', [...])`: giữ nguyên 10 loại hiện có trong `course.ts` (cùng tên trường), thêm:
    - `{ type: 'teach', target: TeachTarget }` với `TeachTarget = { kind: 'word'|'syllable'|'letter'|'rime', id: string }`
    - `{ type: 'pickImage', target: { kind: 'word'|'syllable', id } }`
    - `{ type: 'listenPick', target: { kind: 'syllable'|'letter'|'rime', id } }`
    - `{ type: 'assemble', syllable: string }`
  - `CourseWordSchema`: các trường hiện có + `image: z.string().optional()`.
  - `UnitSchema`: các trường hiện có + `group: z.enum(['intro']).optional()`. `level` vẫn là `'A1'`.
  - `LetterSchema`: `id` (`/^l\d+$/`), `glyph`, `kind: 'vowel'|'consonant'|'digraph'`, `sound` (tên theo âm, "bờ"), `nameAlt?`, `spellingNote?`, `spellingNoteEn?`, `reviewed`.
  - `RimeSchema`: `id` (`/^r\d+$/`), `text`, `regionNote?`, `regionNoteEn?`, `reviewed`.
  - `SyllableSchema`: `id` (`/^y\d+$/`), `text`, `onset: string | null` (mã `l*`), `rime: string` (mã `r*`, hoặc mã `l*` khi vần chỉ là một nguyên âm), `tone: ToneIdSchema`, `en?`, `image?`, `reviewed`.
  - `MediaAssetSchema`: `id` (`/^m\d+$/`), `kind: z.literal('image')`, `source: 'fluent'|'ai'|'other'`, `license`, `credit`, `fluentName?` (tên thư mục trong repo fluentui-emoji), `altVi`, `altEn`, `reviewed`.
- `ToneIdSchema` = enum 6 mã đang dùng trong `packages/content/src/pitch/PitchReferenceFlyweight.ts` (đọc tệp đó để lấy đúng 6 chuỗi).

- [ ] **Bước 1: viết test đỏ** `course-schema.test.mjs`:
  - `test('mọi unit hiện có qua UnitSchema')`: với mỗi `u` của `COURSE.units`, `assert.ok(UnitSchema.safeParse(u).success)`; khi hỏng, in `error.issues` để dễ sửa
  - `test('words.json qua CourseWordSchema')` (dùng `COURSE_WORDS`)
  - `test('từ chối ref lạ')`: `ExerciseRefSchema.safeParse({ type: 'xyz' }).success === false`
  - `test('assemble cần syllable')`: `ExerciseRefSchema.safeParse({ type: 'assemble' }).success === false`
- [ ] **Bước 2:** `pnpm --filter @vietlearning/content build && pnpm --filter @vietlearning/contracts build && pnpm --filter @vietlearning/contracts test` → FAIL (chưa có subpath `./course`).
- [ ] **Bước 3:** viết schema; cập nhật kiểu viết tay trong `course.ts`.
- [ ] **Bước 4:** `pnpm build && pnpm --filter @vietlearning/contracts test` → PASS. `pnpm --filter @vietlearning/host-shell size` không tăng.
- [ ] **Bước 5:** commit `feat(contracts): schema Zod cho khuôn khóa học`.

### Task 2: Kho chữ, vần, tiếng, tranh và hàm tra cứu

**Tệp:**
- Tạo: `packages/content/src/data/course/letters.json`, `rimes.json`, `syllables.json`, `media.json` (bắt đầu với vài mục mẫu đủ cho test, `reviewed: false`); `packages/content/src/course/intro.ts`
- Sửa: `packages/content/src/course/course.ts` (kiểu `Letter`, `Rime`, `Syllable`, `MediaAsset`, `TeachTarget` viết tay khớp schema Task 1), `packages/content/src/index.ts` (export mới)
- Test: `packages/content/test/intro.test.mjs` (`node --test` trên `dist`), bổ sung `packages/contracts/test/course-schema.test.mjs`

**Giao diện (tạo, trong `intro.ts`, export qua `@vietlearning/content`):**
- `LETTERS: readonly Letter[]`, `RIMES: readonly Rime[]`, `SYLLABLES: readonly Syllable[]`, `MEDIA: readonly MediaAsset[]`
- `findLetter(id: string): Letter | undefined`, `findRime(id)`, `findSyllable(id)`, `findMedia(id)`
- `teachTargetText(t: TeachTarget): string | undefined`: chữ hiển thị (`glyph` / `text` / `vi`)
- `isIntroUnit(unit: Unit): boolean` (`unit.group === 'intro'`)
- `rimeText(id: string): string | undefined`: trả `Rime.text`, hoặc `Letter.glyph` khi mã là `l*` (vần một nguyên âm)

- [ ] **Bước 1: test đỏ** trong `course-schema.test.mjs`, thêm:
  - mọi mục 4 tệp JSON qua schema tương ứng;
  - **tham chiếu toàn vẹn**: mọi `Syllable.onset`/`rime`, mọi `image` (của tiếng và của từ), mọi `target.id` trong `teach`/`pickImage`/`listenPick`, mọi `assemble.syllable` của mọi unit đều tra được;
  - `pickImage` chỉ trỏ tới thực thể có `image`;
  - mã không trùng trong mỗi tệp.
  
  `intro.test.mjs`: `findSyllable('y1')?.text` khớp mục mẫu; `rimeText('l1')` trả `glyph` của `l1`.
- [ ] **Bước 2:** `pnpm --filter @vietlearning/content build && pnpm --filter @vietlearning/content test` → FAIL.
- [ ] **Bước 3:** viết `intro.ts` + JSON mẫu (ví dụ `l1` = "a", `l2` = "b", `r1` = "o"… sao cho `y1` = "bò": `onset: 'l2'`, `rime: 'lX'` với `lX` là "o", `tone: <mã thanh huyền>`, `image: 'm1'` = Fluent "Cow").
- [ ] **Bước 4:** `pnpm build && pnpm --filter @vietlearning/content test && pnpm --filter @vietlearning/contracts test` → PASS.
- [ ] **Bước 5:** commit `feat(content): kho chữ cái, vần, tiếng, tranh`.

### Task 3: Dựng bài tập cho 4 dạng mới

**Tệp:**
- Sửa: `packages/exercises/src/types.ts`, `packages/exercises/src/build.ts`
- Test: `packages/exercises/src/build.test.ts` (thêm ca), tạo `packages/exercises/src/buildIntro.test.ts` nếu `build.test.ts` quá dài

**Giao diện:**
- Thêm vào `ChoiceVariant`: `'pickImage' | 'listenPick'`. Mục `choice` thêm `image?: string` (mã `m*`) và `voice?: 'north'` (ép giọng khi phát).
- Thêm vào `ExerciseItem`:
  - `{ kind: 'teach'; key; text: string; sound?: string; meaning?: string; image?: string; note?: string; voice?: 'north' }`. `sound` là thứ được đọc (với `letter` là `Letter.sound`, còn lại là `text`). `note` là `spellingNote`/`regionNote` theo ngôn ngữ giao diện.
  - `{ kind: 'assemble'; key; prompt; target: { onset: string | null; rime: string; tone: ToneId }; pieces: { onsets: string[]; rimes: string[]; tones: ToneId[] }; text: string; image?: string; voice: 'north' }`. `pieces.*` là danh sách **mã**, đã trộn theo seed và có chứa đáp án.
- `refKey`: `teach:<kind>:<id>`, `pickImage:<kind>:<id>`, `listenPick:<kind>:<id>`, `assemble:<id>`. `parseRefKey` là chiều ngược lại (khóa hỏng thì trả `null`).
- `isResolvable`: `pickImage` cần thực thể tồn tại **và** có `image`; các loại mới khác cần thực thể tồn tại.
- `buildItem(ref, seed)`:
  - `teach`: lấy từ thực thể. `voice: 'north'` cho `letter`/`rime`/`syllable`, không đặt cho `word`.
  - `listenPick`: `speak` = chữ cần đọc, đáp án = chữ, nhiễu là **chữ cùng loại** ưu tiên gần âm. Với tiếng: cùng `rime` khác `onset`, rồi cùng `onset` khác `tone`, rồi tiếng bất kỳ có mã nhỏ hơn. Với chữ cái và vần: các chữ cái hoặc vần có mã nhỏ hơn (đã học trước).
  - `pickImage`: `image` = mã tranh, đáp án = chữ, nhiễu như `listenPick`. **Nếu `findMedia(image)` không có thì dựng như `listenPick`** (Điểm cần soi 2). Mục `pickImage` luôn mang sẵn `speak` (chữ cần đọc), để giao diện đổi sang nghe chọn được khi tệp tranh không hiển thị được (Task 4).
  - `assemble`: nhiễu mảnh lấy từ các chữ, vần, thanh có mã **nhỏ hơn hoặc bằng** của tiếng đích (thứ đã học). Mỗi nhóm 3 mảnh, hoặc ít hơn nếu kho chưa đủ.

- [ ] **Bước 1: test đỏ:**
  - `refKey`/`parseRefKey` khứ hồi cho 4 loại mới;
  - `buildItem({type:'assemble',syllable:'y1'}, 1)`: `pieces.onsets` chứa `'l2'`, `pieces.tones` chứa thanh huyền, cùng seed cho cùng kết quả;
  - `buildItem` của `pickImage` khi tranh không tồn tại (mock `findMedia` hoặc dùng mục JSON mẫu không có tranh) cho `variant === 'listenPick'`;
  - `teach` của `letter` có `sound` = `Letter.sound` và `voice === 'north'`; `teach` của `word` không có `voice`;
  - nhiễu `listenPick` của `y1` không chứa chính "bò".
- [ ] **Bước 2:** `pnpm --filter @vietlearning/exercises test` → FAIL.
- [ ] **Bước 3:** cài đặt (mỗi loại một nhánh `case` trong `buildItem`, theo cách các loại hiện có).
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(exercises): dựng bài thẻ dạy, nhìn tranh, nghe chọn, ghép tiếng`.

### Task 4: Kho tranh tải theo unit + giao diện 4 dạng bài

**Tệp:**
- Tạo: `packages/exercises/src/media/mediaPacks.ts`, `packages/exercises/src/media/MediaImage.tsx`, `packages/exercises/src/teach/TeachCard.tsx`, `packages/exercises/src/assemble/AssembleExercise.tsx`
- Sửa: `packages/exercises/src/ExerciseView.tsx`, `packages/exercises/src/choice/ChoiceExercise.tsx` (hiện tranh khi có `image`), `packages/exercises/src/i18n.ts`, `packages/exercises/src/index.ts`, `apps/gateway/src/routes/` (thêm route tranh theo mẫu `audio.ts`)
- Test: `mediaPacks.test.ts`, `TeachCard.test.tsx`, `AssembleExercise.test.tsx`, test route Gateway theo mẫu test của `audio.ts`

**Giao diện:**
- `MEDIA_CACHE = 'becutit-media-v1'`
- `prefetchMediaPack(unitId: string): Promise<number>`: tải `<gateway>/media/packs/<unitId>.json` dạng `{ items: Record<mediaId, fileName> }`, lưu từng tệp vào Cache Storage `MEDIA_CACHE`, trả số tệp. Lỗi mạng thì trả 0, không ném lỗi. Viết song song với `prefetchPack` trong `audio/coursePlayer.ts`, **không sửa** lớp âm thanh.
- `mediaUrl(mediaId: string): string | undefined`: URL của tệp nếu manifest đã tải, không thì `undefined`.
- `<MediaImage id alt onUnavailable? />`: không có URL thì **không render gì** (không ảnh vỡ) và gọi `onUnavailable()`. Ảnh lỗi tải (`onError`) cũng gọi `onUnavailable()`.
- Có metadata nhưng tệp tranh chưa vào cache (offline, gói tranh chưa tải) thì `ChoiceExercise` biến thể `pickImage` phải **đổi ngay sang cách hiện của `listenPick`**: nút nghe đọc `speak`, câu nhắc `listenPickPrompt`. Đổi khi `mediaUrl(image)` là `undefined` lúc render, hoặc khi `onUnavailable` được gọi. Không bao giờ để câu hỏi chỉ còn các lựa chọn mà không có đề. Thuộc tính `alt` lấy `altEn`/`altVi` theo ngôn ngữ giao diện, nhưng nơi gọi truyền `alt=""` + `aria-hidden` khi tranh là đề của `pickImage` (tránh lộ đáp án).
- Gateway: `GET /media/:file` và `GET /media/packs/:file`, đọc từ thư mục cấu hình giống thư mục âm thanh (thêm biến `MEDIA_DIR` vào `apps/gateway/src/config.ts` và `.env.example`, mặc định cạnh thư mục âm thanh). Giữ nguyên cách kiểm tên tệp và đặt header cache của `audio.ts`. Chỉ cho đuôi `.svg`/`.webp`; trả SVG với `Content-Type: image/svg+xml` và `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`.
- `TeachCard`: chữ to, `MediaImage`, nút nghe (`playText(sound, voice ?? dialect)`), nghĩa, ghi chú, nút "Tiếp tục". `onDone` trả `{ key, correct: true, skipped: false, quality: 5, answer: text }`.
- `AssembleExercise`: 3 hàng mảnh (âm đầu, vần, dấu thanh) dạng **nút chạm chọn** (mỗi hàng là một `radiogroup`, dùng được bằng bàn phím), ô kết quả hiện các mảnh đã chọn, nút "Kiểm tra". Đúng khi cả 3 mã khớp `target`. Hiện `text` sau khi kiểm. Chữ hiển thị trên mảnh: âm đầu dùng `Letter.glyph` (âm đầu rỗng thì hiện "∅" kèm nhãn "không có âm đầu"), vần dùng `rimeText`, thanh dùng tên thanh như `toneName` trong `build.ts`.
- Chữ mới trong i18n (vi/en): `teachContinue` "Tiếp tục"/"Continue", `teachListen` "Nghe"/"Listen", `assemblePrompt` "Ghép thành tiếng"/"Build the syllable", `assembleOnset` "Âm đầu"/"Initial", `assembleRime` "Vần"/"Rhyme", `assembleTone` "Dấu thanh"/"Tone mark", `assembleNoOnset` "Không có âm đầu"/"No initial", `assembleCheck` "Kiểm tra"/"Check", `pickImagePrompt` "Hình này là gì?"/"What is this?", `listenPickPrompt` "Nghe và chọn"/"Listen and choose".

- [ ] **Bước 1: test đỏ:**
  - `mediaPacks.test.ts` (mock `fetch` + `caches` theo cách `coursePlayer.test.ts`): sau `prefetchMediaPack('u0a')` thì `mediaUrl('m1')` có giá trị; fetch lỗi thì trả 0 và `mediaUrl` là `undefined`.
  - `ChoiceExercise` biến thể `pickImage`:
    - `findMedia` có metadata nhưng `mediaUrl` trả `undefined` → không có `img`, có nút "Listen" và câu nhắc "Listen and choose";
    - có URL nhưng ảnh bắn `error` → cũng đổi sang nút "Listen".
  - `TeachCard.test.tsx`: có tranh thì có `img`; **không có URL tranh thì không có `img` nhưng vẫn có chữ, nút "Listen", nghĩa**; bấm "Continue" thì `onDone` nhận `correct: true`.
  - `AssembleExercise.test.tsx`: chọn đúng 3 mảnh rồi kiểm thì `correct: true`; sai một mảnh thì `correct: false`; chọn được bằng phím mũi tên trong `radiogroup`.
  - Route Gateway: `GET /media/packs/u0a.json` trả 200 khi tệp có; `GET /media/../x` trả 400/404.
- [ ] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt; `ExerciseView` thêm nhánh `teach` và `assemble`.
- [ ] **Bước 4:** `pnpm --filter @vietlearning/exercises test && pnpm --filter @vietlearning/gateway test` → PASS.
- [ ] **Bước 5:** commit `feat(exercises): kho tranh theo unit, thẻ dạy, bài ghép tiếng`.

### Task 5: Phiên học: thẻ dạy không chấm, tự chèn thẻ dạy cho từ cũ

**Tệp:**
- Sửa: `apps/mfe-path/src/session/lessonSession.ts`, `apps/mfe-path/src/session/SessionRunner.tsx`, `apps/mfe-path/src/LessonScreen.tsx` (truyền `withTeachCards(lesson)` thay cho `lesson.exercises`)
- Tạo: `apps/mfe-path/src/session/teachCards.ts`
- Test: `lessonSession.test.ts` (thêm ca), `teachCards.test.ts`

**Giao diện:**
- `withTeachCards(lesson: Lesson, course: Course = COURSE): ExerciseRef[]`. Với mỗi ref đầu tiên **trong toàn khóa** (duyệt `course.units` → `lessons` → `exercises` theo thứ tự) có trỏ tới từ `w*` (các loại `meaning`, `listen`, `pickImage` có `kind: 'word'`), nếu ref đó nằm trong `lesson` này thì chèn `{ type: 'teach', target: { kind: 'word', id } }` ngay trước nó. Không chèn nếu bài đã có `teach` cho cùng mục. Không chèn cho unit `group: 'intro'` (Nhập môn đặt `teach` tường minh). Bảng "vị trí đầu tiên" tính một lần ở cấp mô-đun.
- `lessonSession.answer`: entry có `ref.type === 'teach'` chỉ tăng `pos`. Không ghi `firstTry`, không vào `skipped`, không quay lại. `summarize` vì thế bỏ thẻ dạy khỏi `total`.
- `SessionRunner.onDone`: nếu `entry.ref.type === 'teach'` thì gọi `advance(r)` và **return** trước mọi `recordAttempt`/`recordMistake`/`addCard`/`reviewCard`. Thêm 4 loại mới vào `SKILL` (`teach`: `'drill'` không dùng tới nhưng bắt buộc cho kiểu `Record`; `pickImage`/`listenPick`: `'drill'`; `assemble`: `'pronunciation'`). Nhãn "câu i/n" chỉ đếm bài không phải `teach`.

- [ ] **Bước 1: test đỏ:**
  - `teachCards.test.ts`: bài `u1l1` có `teach` cho `w1` đứng trước ref đầu tiên của `w1`; `w1` chỉ được dạy **một lần** trong toàn khóa (gọi `withTeachCards` cho mọi bài rồi đếm); bài đã có `teach` tay cho `w1` thì không bị chèn trùng; unit intro giữ nguyên.
  - `lessonSession.test.ts`: phiên `[teach, meaning]`, trả lời teach rồi trả lời meaning sai: `summarize().total === 1`, `mistakes` không chứa khóa `teach:…`, hàng đợi không có teach lặp lại.
- [ ] **Bước 2:** `pnpm --filter @vietlearning/mfe-path test` → FAIL.
- [ ] **Bước 3:** cài đặt.
- [ ] **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(path): thẻ dạy trước khi hỏi, không tính điểm`.

### Task 6: Gắn tranh cho từ cũ + công cụ dựng gói tranh

**Tệp:**
- Tạo: `tools/media/build-media-packs.mjs`, `docs/thiet-ke/NGUON-TRANH.md`
- Sửa: `packages/content/src/data/course/words.json` (thêm `image` cho từ **cụ thể**), `media.json`, `apps/mfe-path/src/LessonScreen.tsx` (gọi `prefetchMediaPack(unitId)` cạnh `prefetchPack`)
- Test: tham chiếu toàn vẹn đã có ở Task 2 sẽ bắt mã sai

**Giao diện:**
- `node tools/media/build-media-packs.mjs --out <MEDIA_DIR> [--fluent <đường dẫn bản clone fluentui-emoji>]`: với mỗi unit, gom mã tranh dùng trong unit (`image` của từ và tiếng mà ref trong unit trỏ tới); với tranh `source: 'fluent'` thì chép `assets/<fluentName>/Flat/*.svg` (bản phẳng). Đặt tên tệp `<sha256 nội dung>.svg`, ghi `packs/<unitId>.json` dạng `{ items: { m1: "<sha>.svg" } }`. Bỏ qua tranh `reviewed: false` khi có cờ `--release`. Bản clone fluentui-emoji nằm **ngoài repo** (không commit tranh gốc vào repo).
- `NGUON-TRANH.md`: nguồn (github.com/microsoft/fluentui-emoji), giấy phép MIT (chép nguyên văn dòng bản quyền "Copyright (c) Microsoft Corporation."), cách chạy script.

- [ ] **Bước 1:** chọn từ có hình trong 49 từ (con vật, đồ vật, người, đồ ăn; **bỏ qua** từ trừu tượng như "xin lỗi", "tôi"), thêm mục `media.json` (`altVi`, `altEn`, `fluentName`), gắn `image` vào `words.json`.
- [ ] **Bước 2:** `pnpm build && pnpm --filter @vietlearning/contracts test` → PASS (tham chiếu toàn vẹn).
- [ ] **Bước 3:** viết script; chạy với bản clone thật vào thư mục tạm; kiểm có `packs/u1.json` và tệp `.svg`.
- [ ] **Bước 4:** chạy Gateway + app (`pnpm dev`), mở một bài unit 1 có từ có hình: thẻ dạy hiện tranh; tắt mạng rồi tải lại: thẻ vẫn hiện (từ cache) hoặc hiện không tranh, không lỗi.
- [ ] **Bước 5:** commit `feat(content): tranh cho từ cụ thể + script dựng gói tranh`.

### Task 7: Nhập môn trên lộ trình, quy tắc bỏ qua, câu hỏi onboarding

**Tệp:**
- Sửa: `apps/mfe-path/src/path/pathModel.ts`, `apps/mfe-path/src/PathHome.tsx` (tiêu đề nhóm "Nhập môn"), `apps/mfe-path/src/i18n.ts`, `packages/state/src/index.ts` (thêm `profile.skipIntro: boolean`, mặc định `false`, có trong `partialize` qua `profile`), `apps/mfe-learner/src/onboarding/OnboardingScreen.tsx` + `i18n.ts`
- Test: `pathModel.test.ts`, `OnboardingScreen.test.tsx`

**Giao diện:**
- `introSkipped(course: Course, done: Done, testedOut: Record<string,string>, skipIntro: boolean): boolean`: `true` khi `skipIntro`, hoặc có ít nhất một bài `done` thuộc unit **không** intro, hoặc có `testedOut` của unit không intro. Hàm thuần, export từ `pathModel.ts`.
- `nextLesson(course, done, testedOut, visible = defaultVisible, skipIntro = false)`: khi `introSkipped(...)` thì bỏ qua các unit `group === 'intro'` lúc tìm bài tiếp theo. `lessonStatuses` và `unitProgress` nhận thêm `skipIntro` và truyền xuống. Mọi chỗ gọi trong `PathHome.tsx`/`LessonScreen.tsx` truyền `profile.skipIntro`.
- **Không** gọi `passTestOut` cho Nhập môn trong bất kỳ trường hợp tự động nào (tránh XP và huy hiệu không xứng).
- Onboarding: thêm bước `{ kind: 'beginner' }` sau `dialect`, trước `level`, với câu "Bạn mới bắt đầu học tiếng Việt hoàn toàn?" / "Are you completely new to Vietnamese?", hai nút "Đúng, tôi mới bắt đầu" / "Yes, I'm brand new" và "Tôi đã biết một chút" / "I know a little". Chọn "mới" thì `completeOnboarding({ ..., level: 1, skipIntro: false })` và kết thúc (bỏ qua xếp lớp). Chọn "biết một chút" thì sang bước `level` như hiện nay, và khi xong gửi `skipIntro: true`. Cập nhật `STEP_NO` (5 bước) và bản đồ quay lại `prev`.
- PathHome: các unit intro hiện dưới tiêu đề "Nhập môn" / "Getting started"; vẫn bấm vào được kể cả khi đã bỏ qua.

- [ ] **Bước 1: test đỏ** (`pathModel.test.ts`, khóa học giả gồm `u0a` intro + `u1`):
  - người mới (`done` rỗng, `skipIntro` false): `nextLesson` là bài đầu `u0a`;
  - có `done['u1l1']`: `nextLesson` là `u1l2` (**Điểm cần soi 1**);
  - `skipIntro` true, `done` rỗng: `nextLesson` là `u1l1`;
  - `testedOut['u0a']` có giá trị: chỉ bài của `u0a` là `done`, bài của `u0b` vẫn chưa (**Điểm cần soi 5**);
  - người đã onboarding nhưng chưa có tiến độ (`skipIntro` false): `nextLesson` là bài đầu `u0a`.
  
  `OnboardingScreen.test.tsx`: chọn "Yes, I'm brand new" thì store có `profile.skipIntro === false`, `onboarded === true`, không gọi API xếp lớp; chọn "I know a little" rồi tự chọn trình độ thì `skipIntro === true`.
- [ ] **Bước 2:** FAIL.
- [ ] **Bước 3:** cài đặt.
- [ ] **Bước 4:** `pnpm --filter @vietlearning/mfe-path test && pnpm --filter @vietlearning/mfe-learner test && pnpm --filter @vietlearning/state test` → PASS.
- [ ] **Bước 5:** commit `feat(path): nhóm Nhập môn, bỏ qua cho người đã học, câu hỏi người mới`.

### Task 8: Âm thanh Nhập môn chỉ giọng Bắc

**Tệp:**
- Sửa: `packages/content/src/course/speakable.ts`, `apps/mfe-path/src/LessonScreen.tsx`, các nơi phát âm trong `TeachCard`/`ChoiceExercise`/`AssembleExercise` (dùng `item.voice`)
- Test: `packages/content/test/speakable.test.mjs`, `LessonScreen` hoặc `coursePlayer` test

**Giao diện:**
- `textsOf` thêm nhánh: `teach` (`sound` và `text`), `listenPick`/`pickImage` (chữ của thực thể), `assemble` (`Syllable.text`).
- Hàm danh sách văn bản theo gói: với unit intro và `dialect !== 'north'` thì trả **mảng rỗng** (script dựng âm thanh sẽ không dựng gói `u0a-south`/`u0a-central`).
- `packDialect(unit: Unit, dialect: Dialect): Dialect` (export từ `@vietlearning/content`): `isIntroUnit(unit) ? 'north' : dialect`. `LessonScreen` gọi `prefetchPack(unitId, packDialect(unit, dialect))`.
- Item có `voice: 'north'` thì phát bằng `playText(text, 'north')`.

- [ ] **Bước 1: test đỏ:** văn bản của gói `u0a` với `south` là `[]`, với `north` có "bò" (nếu bài mẫu có `y1`); `packDialect(u0a, 'south') === 'north'`, `packDialect(u1, 'south') === 'south'`; người học `dialect: 'south'` mở bài `u0a` thì `fetch` được gọi với `…/audio/packs/u0a-north.json` (**Điểm cần soi 4**).
- [ ] **Bước 2:** FAIL. **Bước 3:** cài đặt. **Bước 4:** PASS.
- [ ] **Bước 5:** commit `feat(audio): gói âm thanh Nhập môn luôn giọng Bắc`.

### Task 9: Nội dung đợt 0a (nguyên âm) và chạy trọn một bài

**Tệp:**
- Tạo: `packages/content/src/data/course/unit-0a.json`
- Sửa: `packages/content/src/course/course.ts` (`COURSE.units = [unit0a, unit1, unit2, unit3]`), `letters.json`, `syllables.json`, `media.json`
- Test: e2e `apps/host-shell/e2e/intro.spec.ts` (theo mẫu các spec e2e hiện có), a11y trong `e2e/a11y.spec.ts`

**Nội dung:** `u0a`, `group: 'intro'`, `title` "Nguyên âm", `titleEn` "Vowels", `reviewed: false`. Nguyên âm đơn: a, ă, â, e, ê, i/y, o, ô, ơ, u, ư, mỗi bài 2–3 âm. Mỗi âm: `teach` (letter) → `listenPick` (letter) → với mỗi tiếng ví dụ có tranh: `teach` (syllable) → `pickImage` → `tone` (đọc to, `word` = chữ của tiếng). Có `testOut` khoảng 8 câu gồm `listenPick` và `pickImage`. Tiếng ví dụ chỉ dùng **nguyên âm đứng một mình hoặc một phụ âm rất thông dụng**, ưu tiên tiếng có hình Fluent (ví dụ "cá", "gà", "bò"). Danh sách cụ thể do người làm soạn, giữ `reviewed: false`.

- [ ] **Bước 1:** viết e2e đỏ: người dùng mới chọn "Yes, I'm brand new" → "Học tiếp" mở bài đầu `u0a` → qua thẻ dạy → làm `listenPick` đúng → thấy màn tổng kết. Axe không có lỗi nghiêm trọng ở thẻ dạy và bài ghép tiếng.
- [ ] **Bước 2:** soạn JSON; `pnpm build && pnpm --filter @vietlearning/content test && pnpm --filter @vietlearning/contracts test` → PASS (schema + tham chiếu).
- [ ] **Bước 3:** dựng âm thanh gói `u0a-north` bằng skill `dung-am-thanh` (đọc `.claude/skills/dung-am-thanh/`). **Ghi rõ trong nhật ký rằng âm thanh chưa được người nghe duyệt.**
- [ ] **Bước 4:** dựng gói tranh `u0a` (Task 6). Chạy e2e theo `AGENTS.md` mục 4 → PASS. `pnpm --filter @vietlearning/host-shell size` → không tăng gói đầu.
- [ ] **Bước 5:** commit `feat(content): Nhập môn đợt 0a nguyên âm (nháp)`.

### Task 10–13: Nội dung đợt 0b, 0c, 0d, 0e

Mỗi đợt một task, cùng khuôn với Task 9 (tệp `unit-0b.json` … `unit-0e.json`, thêm vào `COURSE.units` theo thứ tự trước `unit1`, `reviewed: false`, có `testOut`, dựng gói âm thanh `-north` và gói tranh, chạy `pnpm build && pnpm --filter @vietlearning/contracts test`, commit riêng):

- **0b – Thanh điệu** (`titleEn` "Tones"): 6 thanh trên các nguyên âm đã học. `teach` dùng `kind: 'letter'` cho nguyên âm, `tone` để đọc, `listenPick` giữa các tiếng chỉ khác thanh (ví dụ ma/má/mà/mả/mã/mạ, cần thêm phụ âm "m" vào `letters.json` sớm).
- **0c – Phụ âm và chữ ghép** (`titleEn` "Consonants"): b, c/k/q, d, đ, g/gh, h, l, m, n, p, r, s, t, v, x, ch, nh, ng/ngh, ph, th, tr, gi, kh, qu. `Letter.spellingNote` cho luật c/k, g/gh, ng/ngh. Bắt đầu dùng `assemble`. `Rime.regionNote`/ghi chú phụ âm cho các cặp miền Nam đọc khác (v/d, tr/ch, s/x, r/g…).
- **0d – Vần đơn giản** (`titleEn` "Simple rhymes"): vần không có âm đệm (an, am, at, ap, ai, ao, au, ay, en, em, on, om, un…), `assemble` nhiều hơn, `regionNote` cho an/ang, en/eng…
- **0e – Vần khó** (`titleEn` "Harder rhymes"): vần có âm đệm và nguyên âm đôi (oa, oe, uy, uê, iê/ia, uô/ua, ươ/ưa, uyên, oan, oang…).

Tổng số vần các đợt 0d + 0e khoảng 150; danh sách đầy đủ do người làm soạn và ghi vào nhật ký để người bản ngữ duyệt.

### Task 14 (chờ người dùng chọn nhà cung cấp, KHÔNG làm trước): tranh AI cho đồ vật Việt Nam

Chỉ bắt đầu khi người dùng đã chọn nhà cung cấp tạo ảnh (Gemini, GPT hay bên khác). Phạm vi: năng lực `image.generate` trung lập với nhà cung cấp ở Gateway (adapter chọn bằng biến môi trường, khóa ở server, theo cách các adapter TTS/LLM hiện có trong `apps/gateway/src/providers/`), script soạn bài gọi Gateway để tạo WebP khoảng 256 px cho các mục `media.json` có `source: 'ai'`, `reviewed: false` đến khi người duyệt. Trước đó, những tiếng cần tranh AI dùng thẻ không tranh.

### Task 15: Kiểm cuối

- [ ] `pnpm build && pnpm test && pnpm lint:boundaries` → xanh.
- [ ] `pnpm --filter @vietlearning/host-shell size` → gói đầu không tăng so với `main`.
- [ ] e2e + a11y theo `AGENTS.md` mục 4 → xanh.
- [ ] Chạy skill `kiem-truoc-khi-gop` trước khi mở PR vào `main`.
- [ ] Nhật ký: ghi rõ **đã viết / đã chạy thử / đã kiểm thử**, và nội dung, âm thanh, tranh nào còn `reviewed: false` chờ người bản ngữ.
