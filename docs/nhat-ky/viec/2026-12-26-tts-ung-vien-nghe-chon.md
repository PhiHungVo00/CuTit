# Luồng nghe chọn ứng viên TTS cho câu bị loại

Nhánh `feat/tts-ung-vien-nghe` · 26/12/2026

> Ghi chú từ bản nháp trước: [PR #379](https://github.com/PhiHungVo00/CuTit/pull/379) và nhánh `claude/tts-mien-phi` từng giữ `apps/gateway/test/tts.test.mjs`; trong worktree này cũng giữ bản cài `node_modules` từ lockfile (junction cũ ở `.tts-ung-vien-node-modules-link-backup`).

## Đã thực hiện

1. **Khóa & xóa WAV ứng viên** ([audioStore.ts](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/apps/gateway/src/services/tts/audioStore.ts)):
   - Thêm phương thức `remove(key)` dùng `unlink` (bỏ qua `ENOENT`, vẫn kiểm tra `KEY_RE` qua `wavPath`).
2. **Tham số `seed` tương thích ngược** ([tts.ts](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/apps/gateway/src/providers/tts.ts), [server.py](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/tools/tts-local/server.py)):
   - `TtsProvider.synthesize` nhận thêm `seed?: number`.
   - `OpenAiCompatTtsProvider.synthesize` chỉ đưa `seed` vào JSON body khi được truyền.
   - `tools/tts-local/server.py` thêm trường tùy chọn `seed: int | None = Field(default=None, ge=0, le=2**32 - 1)` vào `SpeechRequest`; khi có `seed` thì gieo `random.seed`, `np.random.seed` và `torch.manual_seed` (nếu có `torch`).
3. **Giữ ứng viên, điểm khớp, `applyCandidatePicks`, và thống kê `nguoi-nghe`** ([prebuild.ts](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/apps/gateway/src/services/tts/prebuild.ts)):
   - Mở rộng `StateEntry`: `checkedBy?: 'whisper' | 'gemini' | 'nguoi-nghe'`, `candidates?: AudioCandidate[]`, `candidateSeq?: number`.
   - Thêm `PrebuildOptions.candidates?: number` (mặc định `0` = tắt, giữ nguyên hành vi và cấu trúc state cũ).
   - Thêm `candidateMatchScore(expectedText, heard, heard2?)` tính tỉ lệ âm tiết khớp bỏ dấu thanh (dùng lại `spokenWords`, `baseOf`, `alignSyllables`), lấy lời nghe tốt hơn giữa hai STT và chia cho `max(expected.length, actual.length)`.
   - Khi bật `candidates > 0`: mỗi lần tổng hợp câu (hoặc câu ghép nhiều vế) bị loại sẽ lưu ứng viên dưới khóa `ttsCacheKey({ text, voiceId: <voiceId>/cand-v1/<seq>, speed: 1, dialect })`, chỉ giữ tối đa 3 ứng viên điểm cao nhất và xóa WAV ứng viên bị đẩy ra. Câu đã hết lượt `tries >= maxTries` được tổng hợp thêm cho tới khi đủ `candidates` ứng viên (tối đa `maxTries` lượt mỗi lần chạy).
   - Tách `writePackManifest` dùng chung cho `runPrebuild` và `applyCandidatePicks`; thống kê `passedBy` tự động ghi nhận `'nguoi-nghe · chủ dự án chọn bằng tai'`.
   - Thêm `applyCandidatePicks`: chỉ chấp nhận khóa nằm trong `candidates` của câu (kiểm thêm `KEY_RE`), chép WAV ứng viên sang khóa chính, đặt `status: 'ok'`, `checkedBy: 'nguoi-nghe'`, `rule: 'chủ dự án chọn bằng tai'`, giữ nguyên câu chọn `null`, ghi lại manifest gói.
4. **CLI và trang nghe chọn tĩnh** ([prebuild-tts.ts](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/apps/gateway/scripts/prebuild-tts.ts)):
   - Thêm cờ `--candidates N` (mặc định `0`, kiểm số nguyên không âm) truyền vào `runPrebuild`.
   - Thêm cờ `--pick-file <tệp.json>` chạy offline (không yêu cầu máy chủ TTS/STT), gọi `applyCandidatePicks` cho các gói/miền có trong tệp, in lỗi nếu khóa không hợp lệ, in `passedBy` cuối lượt và thoát mã `1` nếu có lỗi.
   - Thêm `writeCandidatePickPage()` xuất `review/chon.html` (mở trực tiếp qua `file://`, tiếng Việt, theme sáng, dễ dùng trên điện thoại, không thư viện ngoài): mỗi câu bị loại có tối đa 3 thẻ `<audio preload="none" src="../<key>.wav">` kèm % khớp, lời Whisper/Gemini, chọn một bản hoặc “Không bản nào đúng” (mặc định → `null`), nút “Tải tệp chọn” xuất JSON `chon-ung-vien.json` và ô JSON dự phòng.
5. **Kiểm thử** ([tts.test.mjs](file:///C:/D/github/CuTit/.claude/worktrees/tts-ung-vien/apps/gateway/test/tts.test.mjs)):
   - Thêm test cho `candidateMatchScore`, `OpenAiCompatTtsProvider` với `seed`, `runPrebuild` giữ tối đa 3 ứng viên điểm cao nhất & xóa WAV bị đẩy ra, câu đã hết lượt vẫn sinh thêm ứng viên, `applyCandidatePicks` (chặn khóa lạ, chép WAV, đặt state, `passedBy`, giữ `null`), mặc định `candidates=0` không đổi hành vi cũ, và câu nhiều vế ghép ứng viên.

## Chưa kiểm tra / Giới hạn

- Phiên này không chạy lệnh shell theo yêu cầu; **chưa** chạy `tsc -p apps/gateway`, `node --test`, hay kiểm tra cú pháp Python cho `tools/tts-local/server.py`.
- Không sửa `packages/content` hoặc `apps/gateway/package.json`.
- Không chạy dựng tiếng thật, không gọi Gemini thật, không commit, không đẩy nhánh.
- Claude sẽ biên dịch TypeScript, chạy bộ test (kể cả xác nhận test với mã đã build), và kiểm tra xung đột với PR #379 nếu có.
