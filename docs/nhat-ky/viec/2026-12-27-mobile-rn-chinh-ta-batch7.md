# 27/12/2026 — RN Chính tả batch 7 (màn 65)

## Yêu cầu / phạm vi
Chủ dự án đã duyệt mockup màn Chính tả RN sau khi so ảnh web main `68d94b64` với RN CI `91b7fa17`, batch 7. Chỉ sửa UI dạng ghép tiếng và kiểm thử liên quan, giữ artwork/theme sáng, nội dung phát hành, cách chọn mảnh/chấm/bỏ qua hiện hành. Không gộp `main`, không triển khai; nhánh RN đang draft #413. Làm trong checkout cô lập đúng `91b7fa17` và phối hợp với nhánh iOS khác.

## Thay đổi
- `apps/mobile/src/lesson/ExerciseViews.tsx`: preview tiếng Unicode NFC ghép từ mảnh người học thực sự chọn; lưới tối đa 3 cột/hàng, hàng dấu thanh vàng có ký hiệu/nhãn, legend Chữ/Dấu thanh; radio có nhãn và trạng thái trợ năng, lựa chọn thay thế, nút kiểm tra chỉ bật đủ dữ liệu, nút bỏ qua trong luồng cuộn hiện có. Nút nghe dùng `playSample` như cũ; không đưa đáp án vào preview trước khi người học chọn đúng mảnh. Giữ nguyên chấm theo ID, feedback, retry và `onDone`/`onSkip`.
- `composeSyllable.ts`: sao quy tắc hiển thị thuần từ helper web main (không đổi thuật toán chấm). Kiểm thử Unicode và tiếng trong khóa học thật.
- `SessionRunner.tsx`: giảm khoảng cách riêng cho dạng assemble, không thay layout dạng bài khác. `LessonScreen` đã có ScrollView + top/bottom inset; không đặt hành động tuyệt đối trên thanh hệ thống.
- `i18n/lesson.ts`: bản dịch Việt/Anh cho chú giải và dùng tiêu đề bản địa hóa đã có.
- `__tests__/lessonParity.test.tsx` và `__tests__/composeSyllable.test.ts`: kiểm tra trạng thái đầu, đủ nhóm, preview chọn thực, thay lựa chọn, chấm đúng/sai, bỏ nghe không tính điểm sai, tiếng Anh; các trường hợp đặt dấu đặc biệt.
- `scripts/emulator-smoke.mjs`: chỉ bước 65, giữ ảnh trạng thái đầu và thêm click thật chọn/preview và nút bỏ nghe (đủ chiều cao 48dp), ảnh trước bấm, xác nhận 6 câu nghe còn lại. Không sửa bước ghi âm, không thay ngưỡng RMS.

## Kiểm chứng
- Kiểm tra trùng tệp bằng checker read-only: chỉ holder #413/nhánh cùng đã được duyệt, không có holder khác hay dirty local với các đường dẫn đã kiểm. Không dùng máy Windows để build.
- Dependency: `npm ci` (1122 gói, Node 24.24.0, npm 11.21.3) theo lock riêng RN; root `pnpm install --frozen-lockfile` filter gói liên quan (93 gói reuse từ store; supply-chain policy thông qua) với pnpm 11.25.0.
- Kết quả typecheck/Jest/build và các giới hạn ghi tiếp khi chạy xong. Cloud không có Android SDK/KVM/adb hoặc thiết bị iOS thật: cần APK CI sau khi tích hợp và chụp ảnh thực mới (màn 390×844, 320×130% chữ, safe-area). Không coi mockup là ảnh app đã chạy hoặc thử nghiệm thiết bị.
- Kiểm thử #65 cô lập: `npm test -- --runInBand __tests__/composeSyllable.test.ts __tests__/lessonParity.test.tsx` **2 suites / 40 tests PASS**. Typecheck phát hiện một lỗi generic mới (`ToneId` bị suy thành `string`); sửa bằng type argument `AssemblePieceGroup<ToneId>`, không thay đổi logic/UI. Typecheck kết hợp iOS core/remote sau sửa **PASS**.
- Full RN Jest sau ghép iOS core/remote: **21/21 suites, 220 PASS, 1 skipped, 0 FAIL** (220,105 giây); skip là test HTTP release thật trong `contentRelease.test.ts` khi chưa có `RN_CONTENT_TEST_GATEWAY`, không bỏ qua để làm xanh. CI Android thêm đúng một bước `npm test -- --runInBand` sau Gateway fixture đã sẵn sàng, đặt `RN_CONTENT_TEST_GATEWAY=http://127.0.0.1:4030` để chạy luôn test thật. Bước mới 10 phút; giữ nguyên timeout job 85 phút, ngưỡng RMS, mọi bước mic/call/AVD. Checker read-only xác nhận chỉ holder #412/#413 đúng nhánh, không ghi đè phần khác.
- `node --check scripts/emulator-smoke.mjs`, `git diff --check`, kiểm tra apply/reverse patch: PASS. Các bài Jest không thay cho ảnh APK mới, IME và thiết bị thật.

## Kết quả tích hợp cuối (checkout cô lập)
- Commit 33 tệp đã duyệt `6b2c14a59810ce1533a44d5e14a2ca0a51ac9006` (Chính tả, iOS core/remote/font, audio chung, CI Jest) trên head #413 `91b7fa17`. Merge **main vào nhánh draft** cục bộ bằng Git chuẩn, không xung đột: commit kiểm thử `7ff92a0671567e811735ebb9e8f6fdacc147a851`, cha main `3b2a7a21d636b779b2ce9ecd44c873071d7a8af0`. Không gộp #413 vào main hay deploy.
- Build 7 workspace packages, gồm Gateway thật, với frozen pnpm lock đã sync: PASS. Lock npm RN không đổi; đã cài `npm ci`. TypeScript RN tại commit đã sync: PASS. Hợp đồng app-version/admin-rn: **16/16 PASS**.
- Chạy chính `apps/mobile/scripts/smoke-gateway.mjs` trên loopback 4030, PGlite memory, dữ liệu khóa học thử phát hành manifest v1/10 unit, không khóa/provider thật. Full RN `RN_CONTENT_TEST_GATEWAY=http://127.0.0.1:4030 npm test -- --runInBand`: **22/22 suites, 225/225 test PASS, 0 lỗi, 0 skip**, 196,395 giây. Đã chạy test download + restore release HTTP thật vốn bị skip khi chưa trỏ Gateway; không sửa giả dữ liệu để làm xanh. Audio chung/tones, font platform, preview/chấm/bỏ nghe và các suite khác đều qua.
- Vẫn cần APK/Android smoke và ảnh màn thật từ CI, mic PCM khác 0 (không hạ ngưỡng), Xcode RN Simulator + thiết bị thật iOS/Android (push/OAuth/provider/voice/camera). Ghi nhận bộ Jest và local Gateway không thay thế các cổng nghiệm thu đó. Draft #413 giữ chưa merge/chưa phát hành.
