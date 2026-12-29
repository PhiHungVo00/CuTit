# TTS tiếng Việt miễn phí cho nút "Tạo âm thanh" — khảo sát & chọn phương án

> **Cập nhật 29/12/2026:** `CONTENT_TTS_PROVIDER` để trống thì **vẫn tắt** khi không có khóa Gemini. Muốn dùng VieNeu phải đặt `local`. Lý do: tiến trình VieNeu không chạy cùng Gateway, tự bật sẽ khiến trang quản trị báo có dịch vụ đọc trong khi không có. Chỗ nào bên dưới ghi "mặc định `local`" là ý định ban đầu.

> Ngày tra: **2026-12-25**. Người thực hiện: OpenCode (`deepseek-v4.1-flash-free`) trên worktree `tts-mien-phi`.
> Phạm vi: chỉ đọc tài liệu công khai (GitHub/trang chính thức); không gửi mã/dữ liệu dự án, không tạo tài khoản, không nạp tiền.
> Ghi chú công cụ: `websearch` của phiên trả HTTP 402 (cần thanh toán) nên nguồn dưới đây lấy bằng `webfetch` trực tiếp từ tài liệu công khai; các chỗ chưa đọc được nguyên văn được đánh dấu **[chưa xác minh]**.

## 1. Bối cảnh

- Nút **Tạo âm thanh** trong trang soạn gọi `POST /admin/v1/content/audio/synthesize`; Gateway dựng bằng `TtsProvider` (`apps/gateway/src/providers/tts.ts`), lưu WAV PCM ≤ 15 giây (`validateAudioWav`, `apps/gateway/src/services/content/audio.ts`).
- Trước đây mặc định là Gemini TTS khi có `GEMINI_API_KEY` (nếu không có khóa thì tắt). Gemini dùng gói miễn phí có giới hạn ngày, có điều khoản đáng lưu ý cho app dành cho học sinh, và cần khóa.
- Ràng buộc: Gateway chạy trên máy chủ nhỏ **không GPU**; client không giữ khóa (Nguyên tắc 2); gọi qua `TtsProvider` trừu tượng (Nguyên tắc 4); không thêm gói nặng để giải mã MP3 nếu chưa được duyệt.

## 2. Bảng so sánh nguồn TTS tiếng Việt miễn phí

| Nguồn | Mức miễn phí / giới hạn | Giấy phép / điều khoản thương mại & nhúng âm thanh phát hành | 3 miền Bắc/Trung/Nam? | Chạy trên máy nhỏ không GPU? | Định dạng trả về | Ổn định | Kết luận |
|---|---|---|---|---|---|---|---|
| **VieNeu-TTS v3 Turbo** (tự host, đã có `tools/tts-local/server.py`) | Miễn phí không giới hạn khi tự chạy; không cần khóa; tốn CPU/RAM của máy | **Apache-2.0** (README VieNeu-TTS: "License: Apache 2.0 (Free to use)"), cho thương mại và nhúng | **Có**: 25 giọng dựng sẵn chia Bắc/Trung/Nam (vd. Trúc Ly/Bắc, Ngọc Trân/Trung, Thùy Dung/Nam) | **Có**: bản CPU ONNX torch-free, RTF ≈ 0,5 fp32 (≈ 2× thời gian thực); server hiện có dùng fp32, resample 24 kHz | **WAV 24 kHz PCM16** (đúng `validateAudioWav`) | Tự chủ, không phụ thuộc dịch vụ ngoài; chất lượng phụ thuộc CPU (máy yếu chậm hơn) | **CHỌN** — đúng WAV, không khóa, không thêm gói, 3 miền |
| **Piper** (`OHF-Voice/piper1-gpl`) + giọng `vi_VN-vais1000-medium` | Miễn phí tự chạy | **Engine GPL-3.0-or-later**; tài liệu Piper nói không cấp phép riêng cho voice; `MODEL_CARD` của `vais1000` ghi dataset CC-BY 4.0 nhưng Piper cảnh báo giấy phép voice phụ thuộc chuỗi dữ liệu huấn luyện (chưa chắc thương mại) | Hạn chế: danh sách tiếng Việt có `vi_VN` (chủ yếu 1 giọng `vais1000`), không đủ 3 miền | Có (CPU, nhẹ) | WAV | Ổn định (dự án lâu năm) | Loại: engine GPL + pháp lý voice chưa rõ, thiếu giọng 3 miền |
| **MMS-TTS** (`facebook/mms-tts-vie`) | Tự host miễn phí; hoặc HF Inference (cần token, hạn mức) | **CC-BY-NC-4.0** — cấm dùng thương mại | Một giọng, không chọn miền | Có (CPU) | WAV/FLAC | Ổn định | Loại: giấy phép NC |
| **coqui XTTS-v2 / viXTTS** | Tự host | Coqui Public Model License **phi thương mại** [chưa xác minh nguyên văn trong phiên] | Có thể clone giọng, không phải giọng 3 miền dựng sẵn | Cần GPU để nhanh | WAV | — | Loại: giấy phép phi thương mại |
| **Edge TTS** (`rany2/edge-tts`, endpoint đọc của Microsoft Edge) | Miễn phí, **không cần khóa** (dùng endpoint ẩn của Edge) | Không phải API được cấp phép; điều khoản Microsoft Azure/Edge hạn chế dùng lại ngoài trình duyệt Edge, không có SLA hay quyền thương mại rõ ràng [chưa xác minh nguyên văn TOS] | Có giọng `vi-VN-HoaiMyNeural`/`NamMinhNeural` (chủ yếu Bắc/Nam; không rõ miền Trung) | Client gọi mạng, nhẹ | **MP3** (cần giải mã MP3→WAV; Gateway chưa có gói) | Phụ thuộc endpoint ẩn, có thể chặn/đổi bất kỳ lúc nào | Loại: pháp lý không chắc + MP3 + không ổn định |
| **Google Cloud TTS** (Standard/Neural2/WaveNet) | **Có miễn phí**: Standard/WaveNet 4 triệu ký tự/tháng, Neural2/Chirp HD 1 triệu ký tự/tháng; **phải bật thanh toán**, vượt hạn mức tự tính tiền | Điều khoản Google Cloud; cần khóa/tài khoản thanh toán | Có giọng `vi-VN` (Neural2/Standard/WaveNet) | Gọi cloud | LINEAR16/WAV hoặc MP3 | Ổn định | Loại: cần thẻ thanh toán, vượt hạn mức bị tính tiền, không "không khóa" |
| **Azure Speech in Foundry Tools** | Gói **Free F0**: **0,5 triệu ký tự Neural/tháng**; cần khóa + region | Điều khoản Azure; phù hợp thương mại khi dùng gói trả phí | Có giọng `vi-VN` (Nam Minh, Hoài My) | Gọi cloud | WAV/MP3 tùy `X-Microsoft-OutputFormat` | Ổn định | Dự phòng tốt nếu có tài khoản, nhưng không phải "không khóa"; không đặt mặc định |
| **FPT.AI Voice Maker** | **100 000 ký tự/tháng miễn phí**, giới hạn tốc độ; vượt hạn mức trả phí | Cần đăng ký/API key; điều khoản thương mại và quyền dùng âm thanh xuất [chưa xác minh nguyên văn] | 9 giọng theo miền [docs FPT] | Gọi cloud | **MP3** (cần giải mã) | Đăng ký phụ thuộc nhà cung cấp | Loại lần này: MP3 + cần khóa |
| **Pollinations** | Tài liệu 2026 yêu cầu khóa `sk_*` (`Authorization: Bearer`) cho API sinh media; mức miễn phí/credit không rõ | Điều khoản Pollinations [chưa xác minh] | Model audio phụ thuộc model, chất lượng tiếng Việt [chưa xác minh] | Gọi cloud | Audio (định dạng tuỳ endpoint) | Dịch vụ bên thứ ba | Loại: cần khóa, chưa có bằng chứng 3 miền và thương mại |
| **Google Translate TTS** (`translate_tts`) | Miễn phí kiểu không chính thức | Không có API công khai, trái điều khoản Google | Một giọng | Gọi cloud | MP3 | Dễ bị chặn | Loại |
| **Gemini TTS** (đang dùng) | Gói miễn phí giới hạn thấp (10 lượt/ngày/model theo ghi chú cũ; cần khóa) | Điều khoản Gemini API có ràng buộc tuổi/người dùng trẻ em, EEA; cần pháp lý xem | 1 giọng chọn qua prompt director's notes (3 miền qua prompt) | Gọi cloud | PCM L16/WAV | Phụ thuộc hạn mức | **Giữ làm lựa chọn khi có `GEMINI_API_KEY`** |

Nguồn chính đã đọc:
- VieNeu-TTS: <https://github.com/pnnbao97/VieNeu-TTS> (README, mục License Apache 2.0; CPU ONNX RTF ≈ 0,5; 25 giọng 3 miền) và `tools/tts-local/server.py` của repo.
- Piper: <https://github.com/OHF-Voice/piper1-gpl> (`README.md`, `docs/LICENSING.md`, `docs/COMMERCIAL_USE.md`), model card <https://huggingface.co/rhasspy/piper-voices/raw/main/vi/vi_VN/vais1000/medium/MODEL_CARD>.
- MMS-TTS: <https://huggingface.co/facebook/mms-tts-vie> (CC-BY-NC-4.0).
- Edge TTS: <https://github.com/rany2/edge-tts>.
- Google Cloud TTS giá: <https://cloud.google.com/text-to-speech/pricing>.
- Azure Speech giá (F0 0,5M ký tự/tháng): <https://azure.microsoft.com/en-us/pricing/details/cognitive-services/speech-services/>; ngôn ngữ/giọng: <https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support>.
- FPT.AI Voice Maker: <https://docs.fpt.ai/docs/en/speech/documentation/voice-maker>.
- Pollinations APIDOCS: <https://raw.githubusercontent.com/pollinations/pollinations/main/APIDOCS.md> (khóa `sk_*` bắt buộc cho endpoint sinh media).
- Điều khoản Gemini/khảo sát cũ: `docs/thiet-ke/NGUON-API-FREE-THEM.md`, `docs/thiet-ke/DE-XUAT-AI-THAY-THE.md`.

## 3. Phương án chọn

**Chọn `LocalTtsProvider` dùng VieNeu-TTS v3 Turbo chạy trên máy qua `tools/tts-local/server.py` (đã có sẵn trong repo).**

Vì:
1. **Không cần khóa, miễn phí thật, Apache-2.0** — không phụ thuộc credit, không có rủi ro vượt hạn mức bị trừ tiền.
2. **Trả WAV 24 kHz PCM16** — đúng đầu vào `validateAudioWav` (PCM 8/16/24/32 bit, ≤ 15 giây); **không cần thêm gói giải mã MP3**.
3. **Có đủ 3 miền** Bắc/Trung/Nam qua `TTS_VOICE_NORTH/CENTRAL/SOUTH` (mặc định Trúc Ly / Ngọc Trân / Thùy Dung) — giữ được luật D9 (miền Trung luôn `needsHuman`).
4. **Đúng Nguyên tắc 4**: Gateway gọi qua `TtsProvider`, nhà cung cấp chọn bằng biến môi trường; giữ nguyên `OpenAiCompatTtsProvider` cho máy chủ kiểu OpenAI khác.
5. Chạy CPU không GPU (RTF ≈ 0,5 fp32 theo README; máy yếu sẽ chậm hơn, timeout mặc định `CONTENT_TTS_MAX_PROVIDER_MS` = 120 giây).

Đánh đổi: phải có tiến trình `tools/tts-local/server.py` chạy nền trên máy Gateway (không tự khởi động trong Gateway vì Nguyên tắc 1 chỉ áp cho lúc chạy; đây là công cụ soạn nội dung). Nếu chưa chạy, lỗi trả về là 502 `tts_unavailable` và UI báo rõ cách bật.

## 4. Thiết kế thay đổi

- `apps/gateway/src/config.ts`:
  - `TTS_PROVIDER`: thêm giá trị `'local'` (vẫn mặc định `'none'` — TTS người học tắt).
  - `CONTENT_TTS_PROVIDER`: thêm `'local'`; để trống thì **`'gemini'` nếu có `GEMINI_API_KEY`, ngược lại `'local'`** (trước đây là `'none'`).
- `apps/gateway/src/providers/tts.ts`:
  - Thêm `LocalTtsProvider` (`name = 'vieneu-local'`, `promptVersion = 'local-v1'`), bọc `OpenAiCompatTtsProvider`: `POST {TTS_BASE_URL}/audio/speech` với `{ model, input, voice, response_format: 'wav' }`, **không gửi khóa**, kiểm RIFF/WAVE, timeout `CONTENT_TTS_MAX_PROVIDER_MS`, 429 → `tts_quota_exhausted`, lỗi kết nối → `tts_unavailable` kèm gợi ý chạy `tools/tts-local/server.py`, output không phải WAV → `tts_bad_output`.
  - `createContentTtsProvider`: `local` → `LocalTtsProvider`; `gemini` cần khóa; `same` → `createTtsProvider`; `none` → null.
  - `createTtsProvider`: thêm nhánh `local`.
- `.env.example`: ghi rõ `CONTENT_TTS_PROVIDER` nhận `none|gemini|local|same`, mặc định `local` khi không có khóa; `TTS_PROVIDER` nhận `none|gemini|openai-compatible|local`.
- UI quản trị (`apps/admin/src/i18n.tsx`): thông điệp `tts_unavailable` nêu rõ có thể do máy chủ VieNeu trên máy chưa bật (`tools/tts-local/server.py`) hoặc Gemini tạm lỗi, vẫn gợi ý thu âm/tải tệp; thêm test `AudioPanel.test.tsx`.
- Tài liệu: cập nhật `docs/cuoi-du-an-checklist.md` mục Task 14.

## 5. Kiểm thử

- Test viết trước (đỏ): `apps/gateway/test/tts.test.mjs` (LocalTtsProvider + mặc định config) và `apps/gateway/test/admin-content-audio-synthesize.test.mjs` (mặc định không khóa + route 502 khi máy chủ đọc chưa chạy) — đã chạy thấy đỏ (thiếu export, mặc định `none`, route 503).
- Sau khi cài đặt, chạy lại **xanh**:
  - `corepack pnpm --filter @vietlearning/gateway... build` — qua (gồm `packages/*` + `tsc -b` Gateway).
  - `corepack pnpm --filter @vietlearning/gateway exec node --test test/tts.test.mjs test/admin-content-audio-synthesize.test.mjs` — **27/27 đạt**, gồm 2 test mới cho `LocalTtsProvider`/mặc định `local`/route 502 `tts_unavailable` kèm chỉ dẫn.
  - `apps/admin` `tsc --noEmit` qua, `vite build` qua; `vitest run src/content/audio/AudioPanel.test.tsx` — **5/5 đạt** (thêm ca `tts_unavailable` báo có thể do VieNeu trên máy chưa chạy, vẫn còn nút tải tệp; lần chạy đầu 1 ca cũ hết giờ 5 s do máy nguội, chạy lại đạt).
  - `corepack pnpm lint:boundaries` — không vi phạm (1494 module, 4308 phụ thuộc).
- Chưa kiểm: chạy thật với tiến trình `tools/tts-local/server.py` đang bật và nghe chất lượng 3 giọng (cần Python + model VieNeu trên máy, ngoài phạm vi phiên này); chưa thử trên môi trường production không có khóa; `websearch` bị chặn HTTP 402 nên một số dòng điều khoản ghi **[chưa xác minh]**.
