# Bổ sung dạng bài cho chương Nguyên âm, issue #656

Phiên Codex trên nhánh `claude/project-thread-dozavf`. Issue #656 đã nhận việc đúng nhánh. Công cụ dò trùng báo nhánh sao lưu `backup/main-truoc-lech-commit-20261231`. Đối chiếu Git cho thấy tệp `unit-0a.json` trên nhánh sao lưu giống HEAD, và nhánh đó không có PR đang mở. Một số ref cũ không có merge base nên công cụ không kiểm được các ref ấy.

## Nội dung

- `packages/content/src/data/course/unit-0a.json` thêm 12 thẻ tô và 7 câu ghép. Bài đầu theo hai lượt a → cá và o → bò, mỗi lượt học chữ, nghe chọn, tô chữ, học tiếng, chọn tranh, luyện thanh rồi ghép tiếng. Các tiếng thêm vào những bài sau là mẹ (y12), dê (y6), ví (y23), tô (y18), nơ (y13), đều có thẻ dạy trước câu ghép. ă, â, y, u, ư chưa có tiếng mẫu trong `syllables.json` nên mỗi chữ chỉ thêm thẻ tô.
- Giữ bảy ID bài, bài ôn tô chữ `u0al7` và đề vượt 8 câu. Số mục theo thứ tự là 14, 6, 10, 8, 10, 6, 12. Bài đầu có 8 câu được tính trên lộ trình, cùng 4 thẻ dạy và 2 thẻ tô.
- `packages/content/src/course/intro*.ts`, `packages/exercises/src/build.ts`, và bộ chạy bài web/RN dùng vị trí ghép trong bài hiện tại để lấy nhiễu. Âm đầu, vần lấy từ những mảnh đã học trước vị trí đó, luôn kèm đáp án. Dấu thanh lấy trong sáu thanh và loại nhiễu đồng âm theo miền. Ở `u0a` (cập nhật sau ở mục bên dưới), câu cá có một âm đầu và một vần, câu bò có hai âm đầu và hai vần, các câu sau có ba âm đầu và ba vần. Khi cá, nơ, tô gặp lại trong `u0c`, bộ chạy dùng vị trí của bài Phụ âm để giữ các lựa chọn đã học. Ôn ngoài bài dùng lần ghép đầu tiên sau khi đã dạy chữ phụ âm (nếu chưa có thì dùng lần ghép đầu và lấy âm đầu nhiễu từ tiếng đã teach).
- `packages/content/src/data/release.json` được sinh bằng `node tools/content/snapshot.mjs --from-bundled` sau khi ép TypeScript phát lại JSON. Snapshot có version 0, mã nội dung bắt đầu `370132efe2e1`, và đặt build tối thiểu 1000060 cho cả bảy bài Nguyên âm.

## Tiến độ, bản cũ và kho phát hành

- Mốc hoàn thành và đồng bộ lưu theo ID bài nên bài đã xong vẫn xong. Web lưu thứ tự câu và vị trí nhưng so fingerprint của danh sách bài tập trước khi phục hồi. RN so từng khóa câu với hàng đợi đã lưu. Bản nháp theo thứ tự cũ của sáu bài sẽ mở lại từ đầu; phiên đang chạy giữ bộ câu cũ cho tới khi app rảnh và áp dụng kho mới.
- Khi có bản phát hành mới, web/APK có cơ chế kiểm build và thấp hơn 1.0.60 sẽ ẩn cả chương Nguyên âm vì cả bảy bài đều vượt ngưỡng. Nút học tiếp chọn bài được hỗ trợ tiếp theo, `u0bl1` đối với người mới, và lộ trình có dòng yêu cầu cập nhật. Mở thẳng `/bai-hoc/u0al1` hiện màn yêu cầu cập nhật. RN hiện khai báo `RN_APP_BUILD = 1000060` và mở được bài mới. Nếu build hỗ trợ nội dung thấp hơn ngưỡng, bộ lọc RN cũng bỏ qua chương và chặn link trực tiếp. Chưa thử trên APK cũ hoặc thiết bị RN thật.
- Truy vấn chỉ đọc máy chủ thử xác nhận manifest version 17 vẫn có `u0al1..6 = 0`. Web ưu tiên kho tải về/cache nếu đọc được. RN áp dụng kho có version lớn hơn snapshot đóng sẵn, nên v17 cũng ưu tiên hơn snapshot v0. Gộp mã nguồn tự nó chưa đổi gói máy chủ và người học đang dùng kho đồng bộ chưa thấy bài mới. Bản dựng có thể dùng dữ liệu mới khi chạy bằng kho đóng sẵn.
- Kiểm 57 đường dẫn WAV bằng HTTP HEAD, tất cả trả 200. Gói `u0a` v17 có a, ă, â, e, ê, i, y, o, ô, ơ, u, ư, cá, bò đủ Bắc/Trung/Nam. Gói `u0c` v17 có mẹ, dê, ví, tô, nơ đủ ba miền. Năm tiếng này chưa thuộc gói `u0a` v17 của cả ba miền. Hàm gom văn bản của dữ liệu mới đưa chúng vào `u0a` ở cả ba miền. HEAD xác minh tệp có thể truy cập, chưa nghiệm thu giọng bằng tai.

## Kiểm tra

- Trước sửa, `corepack pnpm --filter @vietlearning/content test` đạt 80/80. Sau sửa, đạt 81/81. Schema `UnitSchema` đọc được chương, có kiểm thứ tự tô/ghép, tham chiếu đã duyệt và số mục. Schema dùng mảng bài tập và không áp giới hạn 8–12 cho bài Nhập môn.
- Kiểm tập trung `buildIntro.test.ts` và `composeSyllable.test.ts` đạt 70/70. Test giữ yêu cầu ba mảnh cho các bài ghép ngoài `u0a`, thử cả ba miền và nhiều seed.
- `corepack pnpm build --concurrency=3` đạt 22/22. `corepack pnpm lint:boundaries` không báo vi phạm. `corepack pnpm --filter @vietlearning/host-shell size` đạt 61 mục với DSN giả như CI, giữ nguyên các trần. JS khung + React là 73,34/73,8 kB gzip. Vite gộp `u0a` vào chunk `PitchReferenceFlyweight-*.js`, nằm ngoài mẫu tên của mục “Dữ liệu khóa A1” hiện nay. Đo riêng chunk thực tế là 23.992 B gzip. Giữ nguyên mã và thay riêng sáu mảng câu mới bằng mảng từ HEAD cho 23.906 B, tức phần bài tập tăng 86 B.
- Bốn ca Gateway trong `content-publish.test.mjs` đạt 4/4 trên DB thử. Chúng kiểm gói hợp lệ theo mã băm, thứ tự phát hành, mục chỉ có bản nháp và tham chiếu hỏng.
- Test tập trung ở `mfe-path` đạt 61/61, gồm lộ trình, chặn build cũ và kiểm tra phục hồi phiên đã lưu.
- `node tools/intro-qa/rehearse.mjs --check-only` dừng vì thiếu bộ WAV đúng SHA-256 của `E2E_APPROVED_AUDIO_DIR`. Bốn âm đang phục vụ không trùng bộ WAV đối chiếu lịch sử. Kịch bản rehearsal còn ghim bố cục 10 mục/6 bài và mã gói lịch sử, chưa xác minh được cho snapshot mới.
- Test React Native chạy trên một worktree thử đã có phụ thuộc RN: lần đầu 3 ca `buildExercise.test.ts` (3 miền) trượt vì đòi 3 mảnh ghép ở chương Nguyên âm; agy (Gemini Helium) sửa đúng tệp test đó theo cách test web. Chạy lại: 917 đạt, 5 bỏ qua.
- e2e `intro`, `path`, `progress-sync`, `lesson-scene`: 61 đạt, 31 bỏ qua (cổng riêng 4310/4311).
- `turbo run test` toàn repo trên máy: 41/44 tác vụ đạt. `exercises` và `mfe-social` trượt khi chạy song song, chạy riêng thì đạt. `gateway` 1550 đạt, 5 trượt (thiếu `pg_dump`, hết giờ chờ trên máy).
- agy thử trên web (Pixel 7) u0al1: tô chữ và ghép tiếng chạy được; chưa thử micro, emulator, APK.

## Còn chờ chủ dự án

- Chưa phát hành kho bài.

## Cập nhật âm đầu nhiễu cho chương Nguyên âm (PR 657)

- `packages/content/src/course/intro.ts` thêm bản đồ `taughtSyllableOnsets` ghi vị trí sớm nhất mà mỗi âm đầu xuất hiện qua thẻ `teach` kiểu `syllable`. Trong `packages/content/src/course/introPieces.ts`, khi ghép trong bài (`lessonId` có mốc trong `lessonAssemblies`) mà chưa có chữ phụ âm nào được dạy trước vị trí ghép, hàm lấy thêm âm đầu nhiễu từ các tiếng đã `teach` trước đó (không thêm âm đầu chưa gặp). Ôn ngoài bài (`lessonId` rỗng) và các chương từ `u0c` trở đi giữ nguyên hành vi cũ.
- Web (`packages/exercises/src/build.ts`) và RN (`apps/mobile/src/lesson/buildExercise.ts`) đều gọi chung `introPieceIds`; cập nhật test giữ chính xác số mảnh (`y4`: 1, `y1`: 2, `y12`/`y6`/`y23`/`y18`/`y13`: 3) trong `packages/content/test/intro.test.mjs`, `packages/exercises/src/buildIntro.test.ts`, và `apps/mobile/__tests__/buildExercise.test.ts`.
- So sánh trước/sau bằng script tạm (đã xóa) trên 9.810 tổ hợp (165 câu ghép trong bài + 24 câu `testOut` + 138 tiếng ôn ngoài bài, 3 miền, seed 1–10): **0 khác biệt** ở `u0c` trở đi, `testOut` và ôn ngoài bài. Riêng `u0a`: `cá` có 1 âm đầu (`c`), `bò` có 2 (`c`, `b`), `mẹ`/`dê`/`ví`/`tô`/`nơ` đều có 3 lựa chọn ở cả ba miền (giọng Trung/Nam tự lọc `d` đồng âm với `v`).
- Kiểm tra: `@vietlearning/content` build đạt, test 82/82 đạt; `@vietlearning/exercises` `vitest run` 27/27 tệp (274/274 ca) đạt. Chưa chạy test `apps/mobile` vì worktree thiếu phụ thuộc RN.
- Sửa 2 lỗi rà code PR 657: (1) `intro.ts`/`introPieces.ts` thêm `reviewAssemblies` để ôn ngoài bài dùng lần ghép đầu sau khi đã dạy chữ phụ âm (khớp `origin/main` 0 khác biệt trên 134 tiếng được ghép trên `main`; tiếng chỉ ghép ở `u0a` dùng lần ghép đầu kèm âm đầu từ tiếng đã `teach`); (2) `apps/admin/src/content/LessonPreview.tsx` truyền `lesson.id` vào `buildItem`.
