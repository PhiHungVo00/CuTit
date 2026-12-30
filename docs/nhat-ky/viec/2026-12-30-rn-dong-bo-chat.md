# Nhật ký đồng bộ app React Native (`apps/mobile`) — Chat Cu Tít / Gọi / Nhập vai / Camera từ vựng

- **Ngày:** 2026-12-30
- **Nhánh:** `claude/project-thread-3b1b7e-db-chat` (không đẩy lên remote)
- **Phạm vi đối chiếu:** toàn bộ 33 mục trong `chat.md` (`C:\Users\ADMIN\AppData\Local\Temp\claude\s\182432126098\scratchpad\ra\chat.md`).
- **Giới hạn đã giữ:**
  - Chỉ sửa `apps/mobile` và thêm tệp nhật ký này. Không sửa web, `packages`, `apps/gateway`.
  - Chỉ theme sáng.
  - Không đụng phần PR `#615`, `#611`, hướng dẫn chiếu sáng, kiểm tra cập nhật app, hay các tệp test của `#561` (`aiRealGuard.test.tsx`, `chatBlocks.test.tsx`).
  - Không cài thêm thư viện native mới.
  - **Thay đổi nhỏ trên `apps/mobile/App.tsx`** (PR `#561` và `#618` đang giữ):
    - Thêm state `chatTarget` + đọc query `tinh-huong`/`cuoc` khi điều hướng tới tab `cu-tit` và truyền vào `<ChatScreen />` (mục `#3`).
    - Truyền thêm prop `onOpenRoute={openRoute}` vào `<TutorCallScreen />` (mục `#17`).
- **Commit theo nhóm:**
  1. `3a23177d` — nhóm mất tính năng (`#3`, `#5`, `#8`, `#16`, `#27`, `#28`)
  2. `5689a0a7` — nhóm lệch hành vi Chat (`#1`, `#2`, `#6`, `#7`, `#9`, `#10`, `#11`, `#12`, `#13`)
  3. `2b25b83d` — nhóm lệch hành vi Gọi / Nhập vai / Camera (`#15`, `#18`, `#19`, `#20`, `#22` JS, `#24`, `#25`, `#26`, `#29`, `#31`, `#32`, `#33`)
  4. Commit cuối — nhóm lệch chữ-hình (`#4`, `#14`, `#17`, `#21`, `#23`, `#30`) + nhật ký

## Bảng kết quả đối chiếu và sửa (33 mục)

| # | Khu | Mục | Xác minh | Đã sửa / chưa | Tệp chính | Kiểm bằng gì | Lý do nếu chưa / ghi chú |
|---|---|---|---|---|---|---|---|
| 1 | Chat Cu Tít | Gửi đúng `targetDialect` trong `/v1/chat/turn` | Đúng (cũ gửi `dialect`) | Đã sửa | `apps/mobile/src/chat/chatGateway.ts` | `chatParityGroup2.test.tsx`, `tsc` | |
| 2 | Chat Cu Tít | Gửi `learnerLevel` trong `/v1/chat/turn` | Đúng (thiếu) | Đã sửa | `apps/mobile/src/chat/chatGateway.ts` | `chatParityGroup2.test.tsx`, `tsc` | Đọc từ `getLearningState().onboarding?.level`, kẹp `1..6` |
| 3 | Chat Cu Tít | Mở chat theo `?tinh-huong=<id>` & `?cuoc=<id>` | Đúng (thiếu) | Đã sửa phần Chat + App.tsx | `apps/mobile/src/chat/useConversation.ts`, `ChatScreen.tsx`, `chatGateway.ts`, `App.tsx` | `chatParityGroup1.test.tsx`, `tsc` | **Ghi chú:** sửa tối thiểu `App.tsx` (`#561`/`#618` giữ). Phần `LessonDialogue`/`DialogueRunner` chưa thêm vì `#565` đang giữ `LessonScreen.tsx` & `buildExercise.ts` |
| 4 | Chat Cu Tít | Hiện `Cô giáo Lan` và ẩn avatar khi `persona === 'co_giao'` | Đúng (luôn cứng Bé Cu Tít) | Đã sửa | `apps/mobile/src/chat/ChatScreen.tsx` | `chatParityGroup4.test.tsx`, `tsc` | |
| 5 | Chat Cu Tít | Ghi `recordAttempt('conversation', ...)` (trừ `quick_replies`) | Đúng (thiếu) | Đã sửa | `apps/mobile/src/lesson/learningStore.ts`, `useConversation.ts`, `RoleplaySubScreen.tsx` | `chatParityGroup1.test.tsx`, `aiRealGuard.test.tsx` | |
| 6 | Chat Cu Tít | Flush đồng bộ quyền giọng nói trước `/v1/speech/transcribe` và thử lại 1 lần khi `voice_consent_required` | Đúng (cũ gắn cứng v4) | Đã sửa | `apps/mobile/src/chat/chatGateway.ts` | `chatParityGroup2.test.tsx`, `tsc` | |
| 7 | Chat Cu Tít | Nút "Giữ để nói", đếm ngược từ giây 10, báo `voiceLimitReached` ở 15 giây | Đúng (thiếu) | Đã sửa | `apps/mobile/src/chat/useChatVoice.ts`, `ChatScreen.tsx` | `tsc`, `chatHistory.test.tsx`, `chatBlocks.test.tsx` | Giữ `toggle` dự phòng khi đang thu âm cho trình đọc màn hình |
| 8 | Chat Cu Tít | Thu âm giọng nói trong Chat & Nhập vai trên iOS | Đúng (chặn `Platform.OS !== 'android'`) | Đã sửa | `apps/mobile/src/chat/useChatVoice.ts` | `chatParityGroup1.test.tsx`, `tsc` | Chưa kiểm máy thật/máy ảo iOS |
| 9 | Chat Cu Tít | Phân loại lỗi chụp ảnh trong chat + nút "Mở cài đặt quyền" cho lỗi micro & camera | Đúng (thiếu) | Đã sửa | `apps/mobile/src/chat/ChatScreen.tsx`, `useChatVoice.ts` | `tsc`, `chatHistory.test.tsx` | |
| 10 | Chat Cu Tít | Báo `camera.unsupported` khi bấm chụp ảnh trên máy không hỗ trợ | Đúng (ẩn/vô hiệu không lý do) | Đã sửa | `apps/mobile/src/chat/ChatScreen.tsx` | `tsc`, `chatHistory.test.tsx` | Không cần sửa `App.tsx` |
| 11 | Chat Cu Tít | Lưu tin chữ gửi lỗi vào lịch sử máy và nâng cấp khi gửi lại thành công | Đúng (chỉ lưu lượt hoàn tất) | Đã sửa | `apps/mobile/src/chat/historyStore.ts`, `useConversation.ts` | `chatParityGroup2.test.tsx`, `chatHistory.test.tsx` | `appendRealChatTurn` vẫn chặn tin `failure` chưa xác nhận; dùng `archiveFailedChatText` riêng, bỏ qua ảnh/media và lỗi lượt giả |
| 12 | Chat Cu Tít | Báo lỗi tại chỗ dưới nút Nghe khi TTS thất bại | Đúng (bật hộp thoại `appAlert`) | Đã sửa | `apps/mobile/src/chat/ListenControls.tsx`, `ChatScreen.tsx`, `RoleplaySubScreen.tsx` | `chatParityGroup2.test.tsx`, `tsc` | Dùng `onUnavailable` của `playSample` để tránh popup |
| 13 | Chat Cu Tít | Phát `cutit:thinking` & `agent.ui.action` trên `EventBus` | Đúng (thiếu) | Đã sửa | `apps/mobile/src/chat/useConversation.ts`, `ChatScreen.tsx` | `chatParityGroup2.test.tsx`, `chatBlocks.test.tsx` | |
| 14 | Chat Cu Tít | Cột phụ `ChatAside` (Nhịp học hôm nay + mẹo tiếng Việt) trên màn rộng ≥ 1180 px | Đúng (thiếu) | Đã sửa | `apps/mobile/src/chat/ChatAside.tsx`, `ChatScreen.tsx`, `styles.ts` | `chatParityGroup4.test.tsx`, `tsc` | |
| 15 | Gọi AI realtime | Thăm dò `/v1/live/status` trước hộp đồng ý (chờ tối đa 1 s, ngưỡng `>= 60 s`) | Đúng (kiểm sau đồng ý, ngưỡng `<= 0`) | Đã sửa | `apps/mobile/src/screens/TutorCallScreen.tsx` | `turnCall.test.tsx`, `tsc` | |
| 16 | Gọi AI realtime | Giữ phụ đề, số lượt và tải từ mới khi gọi trực tiếp lỗi chuyển về gọi thường | Đúng (`invalidate()` xóa hết trước `onFallback`) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx`, `TutorCallScreen.tsx`, `CallView.tsx` | `liveTutorCall.test.tsx`, `turnCall.test.tsx`, `tsc` | Lưu snapshot trước `invalidate()` |
| 17 | Gọi AI realtime | Hộp đồng ý gọi trực tiếp & video trực tiếp có nút gập/mở "Chi tiết" và link `/quyen-rieng-tu` | Đúng (thiếu) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx`, `TutorCallScreen.tsx`, `App.tsx` | `liveTutorCall.test.tsx`, `tsc` | **Ghi chú:** truyền `onOpenRoute` 1 dòng ở `App.tsx` (`#561`/`#618` giữ) |
| 18 | Gọi AI realtime | Đồng bộ lại đồng ý và thử nối lại `/v1/live/session` 1 lần khi `live_consent_required` | Đúng (fail thẳng) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx` | `liveTutorCall.test.tsx`, `tsc` | |
| 19 | Gọi AI realtime | Thử lại `/v1/live/words` sau 2 s khi lỗi mạng/5xx và hiện nút "Thử lại" | Đúng (nuốt lỗi) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx`, `TutorCallScreen.tsx` | `liveTutorCall.test.tsx`, `tsc` | Dùng chung `fetchWordsWithRetry` và `liveSummaryMessages` |
| 20 | Gọi AI realtime | Xuống nền → `ended` không gửi phụ đề; nút quay lại về thẳng chat | Đúng (cũ về `consent` / vào tổng kết) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx` | `liveTutorCall.test.tsx`, `tsc` | |
| 21 | Gọi AI realtime | Nhãn trạng thái / tiêu đề tổng kết dùng `convCallMessages` + `callSummary` | Đúng (dùng `liveCallMessages`) | Đã sửa | `apps/mobile/src/call/LiveTutorCall.tsx` | `liveTutorCall.test.tsx`, `tsc` | |
| 22 | Gọi theo lượt | Sóng âm theo độ lớn giọng nói thật (`voice.level`) | Đúng (cứng `0.4`) | **Sửa một phần (JS)** | `apps/mobile/src/call/useCallVoice.ts`, `TutorCallScreen.tsx` | `turnCall.test.tsx`, `tsc` | **Chưa sửa native:** `PcmRecordModule.kt` / `CuTitRecord.m` chưa phát sự kiện `pcmRecordLevel` realtime trong khi thu; không sửa Kotlin/Obj-C vì chưa có môi trường biên dịch native để kiểm |
| 23 | Gọi theo lượt | Báo giờ `resetAt` cụ thể khi hết lượt | Đúng (cũ cố định "0 giờ") | Đã sửa | `apps/mobile/src/chat/chatFailure.ts` | `chatParityGroup4.test.tsx`, `tsc` | |
| 24 | Gọi theo lượt | Áp dụng tốc độ đọc người học cho tiếng đệm `"ừm"` | Đúng (cũ cứng `1`) | Đã sửa | `apps/mobile/src/call/useTurnCall.ts` | `turnCall.test.tsx`, `tsc` | Lấy từ `getSpeechPreferences()` |
| 25 | Nhập vai | Gửi đủ `persona`, `correctionLevel`, `learnerLevel` | Đúng (thiếu cả 3) | Đã sửa | `apps/mobile/src/more/RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `tsc` | |
| 26 | Nhập vai | Gọi `onAccountLocked` khi 403 `account_locked` trong SSE | Đúng (thiếu) | Đã sửa | `apps/mobile/src/more/RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `tsc` | |
| 27 | Nhập vai | Dựng thẻ `AgentBlockView` trong câu trả lời NPC | Đúng (bỏ qua SSE `blocks`) | Đã sửa | `apps/mobile/src/chat/AgentBlockView.tsx`, `RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `chatBlocks.test.tsx`, `tsc` | Tách `AgentBlockView.tsx` riêng để không kéo `safe-area-context` vào `aiRealGuard.test.tsx` |
| 28 | Nhập vai | Nút "Thử lại" khi lượt nhập vai gửi thất bại | Đúng (thiếu) | Đã sửa | `apps/mobile/src/more/RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `tsc` | |
| 29 | Nhập vai | Khóa nút micro khi bận/uploading, hiện `state.UPLOADING`/`STREAMING`/`recHint`/`transcribing`, nút `openSettings` | Đúng (thiếu) | Đã sửa | `apps/mobile/src/more/RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `tsc` | |
| 30 | Nhập vai | Biểu tượng `luyen-tap` thay `★` + nhãn trợ năng `taskDone`/`taskTodo` | Đúng (ký tự `★`, thiếu nhãn) | Đã sửa | `apps/mobile/src/more/RoleplaySubScreen.tsx` | `aiRealGuard.test.tsx`, `tsc` | |
| 31 | Camera từ vựng | Khung xem trước camera trực tiếp (`NativeCameraPreview` + nút "Chụp" / "Tắt camera") | Đúng (cũ mở camera hệ thống) | Đã sửa | `apps/mobile/src/more/CameraStudyPage.tsx`, `studyPhoto.ts` | `tsc`, Android bundle | Dùng lại `liveMedia` / `NativeCameraPreview` có sẵn, dự phòng về `pickStudyPhoto(true)` khi không có `liveMedia`. Chưa kiểm máy thật/máy ảo |
| 32 | Camera từ vựng | Phân loại lỗi chi tiết từ Gateway (`describeGatewayError`) & lỗi camera/tệp ảnh | Đúng (gom lỗi) | Đã sửa | `apps/mobile/src/more/CameraStudyPage.tsx`, `studyPhoto.ts` | `tsc`, Android bundle | |
| 33 | Camera từ vựng | Bắt lỗi `.catch()` khi lưu `cameraConsent` thất bại | Đúng (thiếu `.catch()`) | Đã sửa | `apps/mobile/src/more/CameraStudyPage.tsx` | `tsc`, Android bundle | |

## Tổng kết
- **Đã sửa hoàn tất:** 32/33 mục (trong đó `#3` đã nối xong phía Chat + `App.tsx`, chưa thêm `DialogueRunner` vì `#565` giữ `LessonScreen.tsx`).
- **Sửa một phần:** 1/33 mục (`#22` — đã nối JS nghe `pcmRecordLevel`; chưa sửa mã native Kotlin/Obj-C vì không có môi trường build native).
- **Mục sai (app đã có):** 0/33 mục.
- **Chưa kiểm trên máy thật/máy ảo:** theo yêu cầu không chạy emulator do chạy song song.

## Kết quả kiểm tra cuối
- `npm ci` (trong `apps/mobile`): PASS (1121 gói).
- `npx tsc --noEmit -p .`: PASS (0 lỗi).
- `npx jest --maxWorkers=2`: PASS **67/67 suite** (`756` pass, `5` skip, `0` fail — chạy full 66 pass + `chatParityGroup4.test.tsx` 3/3 pass sau khi thêm mock AsyncStorage).
- `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output "$env:TEMP\rn-chat.bundle"`: PASS (`android (Rspack 1.7.12) compiled successfully in 17.49 s`, `index.bundle 3.63 MiB`).
- Không chạy máy ảo theo yêu cầu.
