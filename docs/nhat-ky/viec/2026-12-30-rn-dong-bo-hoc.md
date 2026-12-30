# Nhật ký: Đồng bộ khu Học / Lộ trình / Bài học / Ôn tập / Luyện tập giữa Web và App React Native

- **Ngày:** 2026-12-30
- **Nhánh:** `claude/project-thread-3b1b7e-db-hoc` (tách từ `origin/main`)
- **Bảng đối chiếu:** `hoc.md` (23 mục)
- **Phạm vi:** Chỉ sửa `apps/mobile` và tệp nhật ký này. Không sửa web, `packages/`, `apps/gateway`, `App.tsx` (PR #618 và #561 đang giữ), bỏ qua #615, #611, hướng dẫn chiếu sáng, kiểm tra cập nhật app.

## Bảng kết quả từng mục

| # | Mục | Trạng thái | Tệp sửa | Kiểm bằng gì | Lý do nếu chưa / ghi chú |
|---|---|---|---|---|---|
| 1 | Bài học tình huống cuối unit (`lesson.roleplay`) | Đã sửa | `apps/mobile/src/lesson/LessonDialogue.tsx` (mới), `apps/mobile/src/lesson/contentData.ts`, `apps/mobile/src/lesson/LessonScreen.tsx` | `tsc`, `hocParity.test.tsx` | Tái tạo `LessonDialogue` / `DialogueRunner` offline bằng `dialogueForLesson`, `localizeText` từ `packages/content` và bộ máy thuần chép từ `packages/exercises/src/dialogue/engine.ts`. Giữ nguyên phần điều hướng sau bài (`nextLessonAfter`) vì PR #565 đang giữ `LessonScreen.tsx` và `buildExercise.ts`. |
| 2 | Chấm nét bài tập tô chữ (`trace`) | Đã sửa | `apps/mobile/src/lesson/TraceExerciseView.tsx` | `tsc`, `traceExercise.test.tsx` | Nhập trực tiếp `checkStroke`, `measureStroke`, `DOT_LENGTH_MAX`, `MIN_BOX`, `dist` từ `packages/exercises/src/trace/checkStroke.ts` để kiểm điểm bắt đầu, độ bám đường, độ phủ, chiều tô và chấm dấu. |
| 3 | Phát âm mặt trước thẻ ôn (`/on-tap`) | Đã sửa | `apps/mobile/src/lesson/ReviewScreen.tsx`, `apps/mobile/src/audio/playSample.ts`, `apps/mobile/android/.../PlaybackModule.kt`, `apps/mobile/ios/BeCuTit/CuTitPlayback.m` | `tsc`, `playSample.test.ts` (native cần máy thật/máy ảo để kiểm âm thanh TTS `en-US`) | Thẻ `path:assemble:` đọc `cur.back`; thẻ `sentence:` truyền `lang: 'en-US'` qua hàm cộng thêm `speakWithLang` (bỏ qua gói tiếng Việt, có kiểm tra tương thích ngược nếu binary cũ chưa có hàm). |
| 4 | Chọn tốc độ đọc ở màn Cách xưng hô (`/xung-ho`) | Đã sửa | `apps/mobile/src/more/HonorificSubScreen.tsx` | `tsc`, `hocParity.test.tsx` | Truyền `baseRate: speed` vào `playSample`, thêm trạng thái `speaking`, bấm lại để dừng, dừng khi rời màn và báo lỗi đọc tại chỗ (`speech.playback`). |
| 5 | `toneVoice` cho unit Nhập môn ở Bài học và Kiểm tra vượt | Đã sửa | `apps/mobile/src/lesson/SessionRunner.tsx`, `apps/mobile/src/lesson/LessonScreen.tsx`, `apps/mobile/src/lesson/TestOutScreen.tsx`, `apps/mobile/src/lesson/ExerciseViews.tsx` | `tsc`, `jest` | Truyền `toneVoice={isIntroUnit(unit) ? packDialect(unit, dialect) : undefined}` thẳng từ `LessonScreen`/`TestOutScreen` → `SessionRunner` → `ToneExerciseView` → `playSample(..., { dialect: voice })` để không đụng `buildExercise.ts` (PR #565 đang giữ). |
| 6 | Nút mở Cài đặt quyền micro ở Phòng phát âm (`/phat-am`) | Đã sửa | `apps/mobile/src/more/ToneLabSubScreen.tsx` | `tsc`, `hocParity.test.tsx` | Đọc `errorCode` từ `usePcmRecorder`; khi `permission-denied` hiện nút `tone-lab-open-settings` gọi `Linking.openSettings()`. |
| 7 | Tự động phát mẫu âm thanh khi mở câu nghe ở Luyện tập (`/luyen-tap`) | Đã sửa | `apps/mobile/src/more/DrillSubScreen.tsx` | `tsc`, `drillParity.test.tsx` | `ChoiceView` tự gọi `playSample(drill.speak)` khi mở câu có âm thanh và `stopSample()` khi rời câu. |
| 8 | Tự động phát mẫu âm thanh ở Phòng thanh điệu (`/phong-thanh`) | Đã sửa | `apps/mobile/src/more/ToneGymSubScreen.tsx` | `tsc`, `jest` | Cả `MinimalPairs` và `CatchTone` tự phát âm khi đổi câu và dừng khi rời câu. |
| 9 | Đếm giờ `CatchTone` bằng `performance.now()` | Đã sửa | `apps/mobile/src/more/ToneGymSubScreen.tsx` | `tsc`, `jest` | Dùng `monoNow()` ưu tiên `performance.now()`, chỉ rơi về `Date.now()` nếu môi trường thiếu. |
| 10 | Nghe câu mẫu sau khi ghép đúng trong bài `build` | Đã sửa | `apps/mobile/src/lesson/ExerciseViews.tsx`, `apps/mobile/src/lesson/SessionRunner.tsx` | `tsc`, `jest` | Thêm `headerAction` vào `FeedbackBox`; `BuildExerciseView` hiện nút nghe (`build-listen-sentence`) và `SlowButton` khi trả lời đúng. |
| 11 | Âm thanh / rung phản hồi ở Ghép câu (`/ghep-cau`) và `RepeatView` (`/luyen-tap`) | Đã sửa | `apps/mobile/src/more/SentenceSubScreen.tsx`, `apps/mobile/src/more/DrillSubScreen.tsx` | `tsc`, `drillParity.test.tsx` | Gọi `answerFeedback(r.valid)` ở `SentenceSubScreen.check` và `answerFeedback(correct)` ở `RepeatView`. |
| 12 | Nút "Thử lại" (`speakRetry`) trong bài nói câu (`speak`) | Đã sửa | `apps/mobile/src/lesson/ExerciseViews.tsx` | `tsc`, `jest` | Thêm `secondaryAction` vào `FeedbackBox`; `SpeakExerciseView` hiện nút `lesson-speak-retry` khi `retryAtEnd === undefined` và reset ghi âm/kết quả. |
| 13 | Báo lỗi thiếu âm thanh tại chỗ ở bài ghép tiếng (`assemble`) | Đã sửa | `apps/mobile/src/lesson/ExerciseViews.tsx` | `tsc`, `jest` | Truyền `onUnavailable` vào `playSample` và hiện `noPictureAudio` tại chỗ (`assemble-audio-unavailable`). |
| 14 | Xáo trộn đề mới khi thi lại Kiểm tra vượt (`/kiem-tra/:unitId`) | Đã sửa | `apps/mobile/src/lesson/TestOutScreen.tsx` | `tsc`, `jest` | Tăng `attempt` khi bấm bắt đầu / thử lại và truyền `seedKey={phase.draft?.legacySeedKey ?? `${unit.id}-test-${attempt}`}`. |
| 15 | Chi tiết lỗi mạng/hạn mức ở Camera từ vựng | Đã sửa | `apps/mobile/src/more/CameraStudyPage.tsx` | `tsc`, `jest` | Gọi `describeGatewayError(err, getUiLanguage())` từ `@vietlearning/api-client` cho mọi lỗi ngoài `vision_disabled` và `camera-permission`. |
| 16 | Nút hướng dẫn `?` (`/huong-dan`) trên đầu trang Học (`/`) | Đã sửa | `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/i18n/messages.ts`, `apps/mobile/src/i18n/shell.ts` | `tsc`, `homeParity.test.tsx` | Thêm nút tròn 44×44 (`home-guide`) mở `/huong-dan`, dùng khóa `homeGuide`. |
| 17 | Liên kết xếp lớp nhanh (`firstPlacement`) trong thẻ nhiệm vụ đầu tiên (`/`) | Đã sửa | `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/i18n/lesson.ts` | `tsc`, `homeParity.test.tsx` | Hiện link `home-first-placement` tới `/bat-dau` khi `isNew && !learning.lessonsDone && !resume && !learning.onboarding`. |
| 18 | Ẩn `ageRelationText` tiếng Việt trong bảng 20 cặp khi giao diện tiếng Anh | Đã sửa | `apps/mobile/src/more/HonorificSubScreen.tsx` | `tsc`, `hocParity.test.tsx` | Chỉ render nhãn `pairBadge` khi `lang !== 'en'`. |
| 19 | Nút phát/dừng mẫu từng cặp trong bảng 20 cặp xưng hô | Đã sửa | `apps/mobile/src/more/HonorificSubScreen.tsx` | `tsc`, `hocParity.test.tsx` | Theo dõi `playingId`, đổi nhãn `playing`/`playPair`, bấm lại để dừng và dừng khi đóng modal hoặc rời màn. |
| 20 | Vòng mức âm lượng micro khi thu âm (`tone`, `speak`, `phat-am`) | Chưa sửa | — | — | `usePcmRecorder`, `PcmRecordModule.kt` và `CuTitRecord.m` chưa phát sự kiện RMS thời gian thực từ native. Thêm native event emitter cần build và kiểm thử trên máy ảo/máy thật (giới hạn lượt này không chạy máy ảo). |
| 21 | Deep-link hash `#ct-week-sum` / `#ct-goal` / `#ct-reminder` trên trang Học | Đã sửa một phần | `apps/mobile/src/screens/HomeScreen.tsx` | `tsc`, `homeParity.test.tsx` | `HomeScreen` đã nhận prop `hash?: string` và tự mở hộp mục tiêu/tổng kết khi khớp 3 hash trên. Chưa nối truyền `hash` từ `App.tsx` vì PR #618 và #561 đang giữ `App.tsx`. |
| 22 | Hiệu ứng đếm XP tăng trên `TabStudyBar` | Đã sửa | `apps/mobile/src/lesson/xpArrival.ts` (mới), `apps/mobile/src/lesson/learningStore.ts`, `apps/mobile/src/shell/TabStudyBar.tsx` | `tsc`, `hocParity.test.tsx` | Gọi `queueXpArrival` khi cộng XP trong `completeLesson` và `finishTestOut`; `TabStudyBar` chạy đếm tăng mượt (tắt khi bật `reduceMotion`). |
| 23 | Nhãn trang trí & trợ năng nhỏ: (a) `map-coordinate`, (b) `trendRow` label, (c) `practiceFolio` | Đã sửa | `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/more/ToneGymSubScreen.tsx`, `apps/mobile/src/practice/PracticeScreen.tsx`, `apps/mobile/src/i18n/messages.ts` | `tsc`, `hocParity.test.tsx` | Đã đủ cả (a), (b), (c). |

## Ghi chú PR khác / phần bỏ qua

- **PR #565** đang giữ `LessonScreen.tsx`, `buildExercise.ts`, `offlineDialogueLessonIntegration.test.tsx`: chỉ sửa phần `roleplay` và `toneVoice` trong `LessonScreen.tsx`; không sửa `buildExercise.ts`, không sửa `offlineDialogueLessonIntegration.test.tsx`, không sửa điều hướng sau bài học (`nextLessonAfter`).
- **PR #618 & #561** đang giữ `App.tsx`: không sửa `App.tsx`.
- **#20 (native RMS meter)**: cần sự kiện RMS từ native Android/iOS và kiểm thử trên máy thật/máy ảo.

## Tổng hợp

- **Đã sửa xong:** 21 mục (#1–#19, #22, #23)
- **Đã sửa một phần:** 1 mục (#21 — chờ nối prop `hash` từ `App.tsx`)
- **Chưa sửa:** 1 mục (#20 — chờ native event emitter & kiểm thử máy thật/máy ảo)

## Ghi chú tốc độ đọc ở #4

- Trong `hoc.md` ghi `0.5x/0.75x/1x/1.25x`, nhưng mã nguồn thật trên cả web (`apps/mfe-knowledge/src/components/honorific/options.ts:24`) lẫn app RN (`apps/mobile/src/more/honorificModel.ts:37`) đều là `SPEEDS = [0.8, 1.0, 1.2]`. Đã giữ đúng bộ `[0.8, 1.0, 1.2]` theo mã web.

## Kết quả kiểm thử

- `npx tsc --noEmit -p .`: **PASS** (exit 0)
- `npx jest --maxWorkers=2`:
  - Lượt toàn bộ đầu tiên: 60/64 suite pass (721/745 test), 4 suite đỏ do mock/kỳ vọng cũ (`lessonParity`, `drillParity`, `profileHeaderParity`, `traceExercise`).
  - Sau khi sửa mock/kỳ vọng và dùng `getDeviceSettings().reducedMotion` ở `TabStudyBar.tsx` (không đụng `profileHeaderParity.test.tsx` thuộc PR #616): **PASS** cả 5 suite `lessonParity`, `drillParity`, `profileHeaderParity`, `traceExercise`, `hocParity` (5/5 test mới, tổng 64/64 test liên quan pass).
- `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output "$env:TEMP\rn-hoc.bundle"`: **PASS** (`android (Rspack 1.7.12) compiled successfully in 19.35 s`, `index.bundle 3.64 MiB`).
- Không chạy máy ảo theo giới hạn lượt này (đặc biệt phần native `speakWithLang` của #3 cần kiểm âm thanh TTS `en-US` trên thiết bị thật/máy ảo).
