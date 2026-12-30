# Chuỗi dự phòng AI, hạn mức theo giờ Việt Nam, trần toàn cục

> Áp dụng cho `apps/gateway`. Quyết định ngày 20/11/2026: xếp tầng **nhiều API miễn phí** (OpenRouter `:free`, Groq, Cloudflare, Nous…) sau Gemini; chấp nhận rủi ro dữ liệu của tầng free. Danh sách nhà cung cấp cuối cùng CHƯA chốt nên mọi thứ cấu hình bằng biến môi trường, không sửa code.

## 1. Cấu hình chuỗi

Ba biến, mỗi biến là danh sách `nhà_cung_cấp[:model]` cách nhau bằng dấu phẩy, thử **từ trái sang phải**:

| Biến | Dùng cho | Mặc định khi không đặt |
|---|---|---|
| `LLM_CHAIN` | chat, nhập vai, gọi thoại, hỏi văn hóa, giải thích bài tập | `gemini` nếu có `GEMINI_API_KEY`, không thì bộ giả lập (`mock: true`) |
| `VISION_CHAIN` | ảnh trong chat, khung hình gọi video, Camera từ vựng | `gemini` + (nếu có khóa) `groq:qwen/qwen3.8-27b` + `openrouter:google/gemma-4-31b-it:free` + `openrouter:nvidia/nemotron-3.5-super-vl:free` (VISION-DP) |
| `STT_CHAIN` | chép lời giọng nói (và chấm phát âm) | như trên |
| `STT_CHAIN_CONSENT4` | như `STT_CHAIN`, nhưng chỉ cho app gửi `voiceConsent` từ 4 trở lên | không dùng (mọi app đi `STT_CHAIN`) |

Ví dụ:

```
LLM_CHAIN=gemini,openrouter:google/gemma-4-31b-it:free,groq:openai/gpt-oss-120b
VISION_CHAIN=gemini,groq:qwen/qwen3.8-27b,openrouter:google/gemma-4-31b-it:free,openrouter:nvidia/nemotron-3.5-super-vl:free
STT_CHAIN=gemini,groq:whisper-large-v3-turbo
```

- Dấu `:` **đầu tiên** tách tên nhà cung cấp khỏi model; model được chứa `/` và `:` (vd. `...:free`).
- **Nhà cung cấp có sẵn URL gốc:** `openrouter`, `groq`, `nous`, `cloudflare`. Khóa ở `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `NOUS_API_KEY`, `CLOUDFLARE_API_KEY` (+ `CLOUDFLARE_ACCOUNT_ID`). Ghi đè URL bằng `<TÊN>_BASE_URL`.
- **Nhà cung cấp khác** (kiểu OpenAI `/chat/completions`, `/audio/transcriptions`): đặt `<TÊN>_BASE_URL` và `<TÊN>_API_KEY`, rồi dùng `ten:model` trong chuỗi.
- `<TÊN>_JSON_MODE` = `json_object` (mặc định) | `json_schema` (structured output) | `none`. Nếu nhà cung cấp trả 400 vì `response_format`, Gateway tự thử lại không có rồi nhớ.
- **Mục thiếu khóa/URL/model bị bỏ qua và ghi log cảnh báo** (một tệp env dùng chung nhiều máy), không làm Gateway dừng. Không còn mục nào ⇒ bộ giả lập.
- `LLM_CHAIN` **không** tự áp cho ảnh: nguồn chỉ nhận ảnh khi nó nằm trong `VISION_CHAIN` (nguồn đó được dựng với `vision: true`). Gemini luôn nhận ảnh và âm thanh.
- STT kiểu Whisper: `groq:whisper-large-v3-turbo` gọi `POST {base}/audio/transcriptions`, ngôn ngữ `STT_LANGUAGE` (mặc định `vi`). Lưu ý nhật ký D9: Whisper nghe thanh Huế và từ đơn kém, cần thử chất lượng trước khi bật.

## 2. Cách chuỗi hoạt động

Khi một nguồn gặp **429 / 5xx / timeout / lỗi mạng / JSON không qua Zod của nơi gọi**, Gateway thử nguồn kế (`accept` ở `JsonRequest` là bộ kiểm Zod của nơi gọi, Nguyên tắc 6).

- **Ngắt mạch tạm (mỗi nguồn):** 429 hoặc 401/402/403/404 ⇒ nghỉ `AI_BREAKER_MS` (mặc định 3 phút; theo `Retry-After` nếu có, trong khoảng 30 s … 4× giá trị này). Timeout/5xx **liên tiếp** `AI_BREAKER_FAILURES` (3) lần ⇒ nghỉ `AI_BREAKER_TRANSIENT_MS` (1 phút). Hết hạn nghỉ ⇒ cho thử lại một lần. JSON sai không làm ngắt mạch.
- **Ngân sách thời gian:** client chờ ~10 s nên cả chuỗi dùng tối đa `LLM_CHAIN_BUDGET_MS` (9 s). Nguồn đang gọi chừa lại `AI_CHAIN_RESERVE_MS` (3 s) cho nguồn dự phòng kế tiếp (một lần, không nhân theo số nguồn), nên nguồn đầu chậm không ăn hết thời gian của dự phòng. **Đánh đổi:** chuỗi nhiều nguồn ⇒ nguồn đầu chỉ còn ≈ 6 s (Gemini hôm 20/11 đo được 6–9 s, thậm chí timeout 8 s với prompt gia sư thật). Muốn cho Gemini nhiều thời gian hơn: tăng `LLM_CHAIN_BUDGET_MS` (tối đa 9,5 s) hoặc giảm `AI_CHAIN_RESERVE_MS`.
- **Không thử nguồn khác** khi `llm_blocked` (bộ lọc an toàn) hoặc lỗi do yêu cầu của ta. 4xx của nhà cung cấp do yêu cầu (400/413/415/422) vẫn thử nguồn kế nhưng **không tính vào ngắt mạch** (ảnh hỏng của một người không làm nguồn nghỉ cho mọi người). Nếu MỌI nguồn đã gọi đều trả 4xx do yêu cầu ⇒ `422 llm_rejected`, **không hoàn lượt** (chặn đốt trần chung bằng dữ liệu hỏng). Đánh đổi: nguồn cấu hình sai luôn trả 400 không bị ngắt mạch — theo dõi log `AI source failed`.
- **Hết chuỗi ⇒ `503 llm_busy`** (kèm `retryAfterSec` nếu có nguồn đang ngắt mạch). Với chat: **không** trả lời mẫu trá hình AI (mock chỉ khi chưa cấu hình AI).
- **Nguồn đã trả lời:** log `AI source answered {chain, source, ms}` (không có khóa); header `x-ai-provider: <nguồn>` ở các route trả JSON một lần (chat JSON, vision, culture, explain, transcribe). Luồng SSE đã gửi header trước khi gọi AI nên chỉ có log.
- Trạng thái ngắt mạch nằm **trong RAM từng instance** (không chia sẻ giữa các instance; khởi động lại là xóa).
- **Đánh đổi đã biết:** khi MỌI nguồn đang ngắt mạch, Gateway trả `llm_busy` ngay (không thử lại) cho tới khi hết hạn nghỉ. Với chuỗi chỉ một nguồn (mặc định `gemini`), một lần 429 vì RPM ⇒ mọi người dùng nhận `llm_busy` tới 3 phút; nên đặt `AI_BREAKER_MS` nhỏ hơn (vd. 30000) cho chuỗi một nguồn, hoặc thêm nguồn dự phòng.

## 3. Hạn mức

- **Không trừ lượt khi AI lỗi:** `chat/turn`, `speech/transcribe`, `speech/assess`, `vision/label`, `culture/ask`, `practice/explain` trừ trước (để chặn sớm) rồi **hoàn lại** nếu AI lỗi/hết chuỗi. Hoàn vào đúng ngày đã trừ (request vắt qua 00:00 VN không tặng lượt cho ngày mới) và không xuống dưới 0. **Ngoại lệ `llm_blocked` và `llm_rejected`** (bộ lọc an toàn từ chối nội dung người gửi): KHÔNG hoàn — lỗi do người gửi, nhà cung cấp đã tính phí, nếu hoàn thì một người đốt được trần chung mà không tốn lượt. Đường không có AI (mock) vẫn trừ như cũ.
- **Hai mã lỗi khác nhau:** `429 quota_exceeded` (hết lượt; kèm `capability`, `resetAt`, và `scope: "global"` nếu là trần chung) và `503 llm_busy` (AI bận; không trừ lượt; thử lại được).
- **`remaining`** (`turns`, `llmTokens`, `sttSeconds`, `visionImages`; không âm) có trong kết quả mọi route AI trên và trong sự kiện SSE `done` (`turnsLeft` giữ để tương thích).
- **Ngày hạn mức = ngày giờ Việt Nam (UTC+7):** đổi ngày lúc 00:00 giờ Việt Nam = 17:00 UTC; `resetAt` là mốc đó. Khóa ngày là chuỗi `YYYY-MM-DD` tính theo UTC+7 (cột DB vẫn tên `usage_day_utc`, không đổi tên để khỏi migration phá vỡ).
  - *Chuyển đổi lúc triển khai:* khóa cũ (ngày UTC) và mới trùng nhau trong 00:00–17:00 UTC (đếm tiếp). Từ 17:00 UTC khóa mới nhảy sang ngày kế ⇒ người đã dùng trong khung 17:00–24:00 UTC của ngày triển khai được đếm lại từ 0 **một lần** (tối đa một ngày hạn mức; không mất lượt, không cộng nhầm). **Nên triển khai trong khoảng 00:00–17:00 UTC** để hiệu ứng này bằng 0.
- **Trần toàn cục (cả app, mỗi ngày giờ VN):** `GLOBAL_MAX_TURNS_PER_DAY` (2000), `GLOBAL_MAX_LLM_TOKENS_PER_DAY` (4 000 000), `GLOBAL_MAX_STT_SECONDS_PER_DAY` (28 800 = 8 giờ, trần Whisper của Groq), `GLOBAL_MAX_VISION_PER_DAY` (500); `0` = tắt. Lưu bảng `ai_global_usage` (migration `0007`), cộng nguyên tử như `ai_usage`. Hết trần ⇒ `429 quota_exceeded` + `scope: "global"`, phần đã trừ của người dùng được hoàn. **Lỗi AI hoàn lượt NGƯỜI DÙNG nhưng chỉ hoàn trần chung khi chưa gọi nhà cung cấp nào** (mọi nguồn đang ngắt mạch/bỏ qua); lần gọi đã chạm nhà cung cấp (kể cả lỗi, JSON sai, `llm_blocked`) vẫn tính vào trần chung vì trần này bảo vệ hạn mức của nhà cung cấp. Token ở trần chung đếm ước lượng trước khi gọi **rồi bù phần chênh theo token thật** ở `chat/turn` (như hạn mức người dùng; culture/explain hiện chỉ đếm ước lượng). Đặt các trần theo hạn mức free thật của nguồn **rẻ nhất** trong chuỗi.
- Chưa làm: trần theo **từng nhà cung cấp** (hiện ngắt mạch sau 429 thay thế một phần); quota gọi thoại theo giây nói; gói trả phí/free.

## 4. Số đo thật ngày 20/11/2026 và thứ tự chuỗi khuyến nghị

- **Groq** `qwen/qwen3.8-27b`: `/v1/chat/turn` thật (prompt gia sư, JSON qua Zod) trả lời 0,7–0,9 s. STT `whisper-large-v3-turbo` với `docs/d9-tts-mau/cau-theo-mien/north.wav` ra đúng câu trong ~1 s.
- **Gemini** `gemini-3.5-flash-lite`: với prompt chỉ ~20 token vẫn mất 1–7 s (thường 4–6 s), thỉnh thoảng 503 "high demand", và STT/chat thật có lúc chạm timeout 8 s. Đo bật/tắt `thinkingLevel: minimal` (12 lượt): không khác biệt có ý nghĩa; `thinkingBudget: 0` bị từ chối (400). Thinking không được tính token ⇒ **không phải do độ dài prompt hay thinking mà do độ trễ phía dịch vụ**, nên không rút gọn prompt. Cách xử lý đúng: **đặt nguồn nhanh trước, Gemini sau** (khi Gemini là nguồn cuối nó nhận toàn bộ ngân sách còn lại, ≈ 8,5 s sau hai lần 429 nhanh; đã có test).
- **Groq free chỉ 8 000 token/phút** (header `x-ratelimit-limit-tokens`): prompt gia sư ≈ 3 000 token ⇒ cả app chỉ vài lượt chat/phút trên Groq; 429 thì ngắt mạch rồi sang nguồn kế. `gpt-oss-120b` cũng là model suy luận (có thể trả `content` rỗng nếu `max_tokens` thấp).
- Thứ tự đề xuất đã ghi trong `.env.example`: `LLM_CHAIN=groq:qwen/qwen3.8-27b,groq:openai/gpt-oss-120b,gemini`, `STT_CHAIN=groq:whisper-large-v3-turbo,gemini`, `VISION_CHAIN=gemini,openrouter:<model vision :free>`.

### Vision dự phòng miễn phí (VISION-DP, đo thật 22/11/2026)

Lý do: Gemini hay 503/timeout nên ảnh chat/gọi video báo "Cu Tít đang bận" (phát hiện ở DA2-T9). Gọi `GET /models` của từng hãng bằng khóa thật, thử 3 ảnh mẫu (táo, nhà, cốc), qua đúng `createAiProviders` + `FallbackLlmProvider`:

| Nguồn | Vai trò | Độ trễ đo | JSON mode | Giới hạn free | Ảnh |
|---|---|---|---|---|---|
| `groq:qwen/qwen3.8-27b` | dự phòng 1 | 0,4–2 s | `json_object` (trang vision của Groq nói hỗ trợ cả khi có ảnh); không ghi `json_schema` | **8 000 token/phút**, 30 RPM, 1 000 RPD, 200 K token/ngày (bảng rate-limit ghi "Developer plan"; free có thể thấp hơn, xem console). Mỗi ảnh ≈ 2 048 token ⇒ **chỉ ~3 ảnh/phút** (429 thật gặp khi gửi dồn); 429 ⇒ ngắt mạch rồi sang nguồn kế | ≤ 3 ảnh/yêu cầu; ≤ 20 MB (URL); app gửi JPEG ≤ 768 px nên rất xa trần |
| `openrouter:google/gemma-4-31b-it:free` | dự phòng 2 | 3,2 s khi qua; **thường 429 "temporarily rate-limited upstream"** | `response_format` có | `:free`: 20 RPM; **50 request/ngày** nếu chưa nạp ≥ 10 credit, 1 000/ngày nếu đã nạp | PNG/JPEG/WebP/GIF, data URI; không ghi trần dung lượng |
| `openrouter:nvidia/nemotron-3.5-super-vl:free` | dự phòng 3 | 2,5–7 s | `response_format` + structured_outputs | như trên (dùng chung hạn mức OpenRouter free) | như trên |

- Gemma-4-26b-a4b cũng 429 upstream cùng lúc nên không dùng. Nemotron là model suy luận: có lần `content` rỗng (chỉ suy luận) ⇒ `llm_bad_output` ⇒ nguồn kế (đã có test) và có lần trả lời bằng tiếng Anh (tên vật vẫn đúng; Zod chỉ kiểm cấu trúc).
- Chạy thật (3 ảnh × 3 cấu hình): Gemini đứng đầu trả lời được 2/3 ảnh (2–6 s) và ảnh đầu bị Groq nhận thay; Gemini đặt cuối ⇒ Groq trả lời cả 3 (0,5–1,6 s); chỉ OpenRouter ⇒ gemma 429 hết, nemotron trả lời cả 3 (3,6–5,2 s). Dự phòng chạy đúng, nhãn nguồn đúng (`x-ai-provider`).
- Nguồn tài liệu: https://console.groq.com/docs/vision · https://console.groq.com/docs/rate-limits · https://openrouter.ai/docs/api-reference/limits · https://openrouter.ai/docs/guides/overview/multimodal/image-understanding.md
- Đánh đổi: mọi dự phòng đều free-tier nên dùng chung hạn mức nhỏ; tải cao vẫn có thể hết chuỗi ⇒ `503 llm_busy`, **không trừ lượt** (đã có test route).

### Chép lời bằng Gemini Transcribe (đo thật 23/12/2026)

`gemini:gemini-transcribe-1` là model chuyên chép lời, gọi qua Interactions API, ngôn ngữ `vi-VN`. Mục `gemini:<model>` có chữ `transcribe` trong `STT_CHAIN` hoặc `STT_CHAIN_CONSENT4` tự dùng bộ nối này.

| Nguồn | Sai từ, 15 câu sạch | Sai từ, 5 câu ồn | 3 đoạn im lặng hoặc nhiễu | Trung vị |
|---|---|---|---|---|
| `groq:whisper-large-v3-turbo` | 11,1% | 16,7% | bịa câu cả 3 | 677 ms |
| `groq:whisper-large-v3` | 8,9% | 6,7% | bịa câu cả 3 | 730 ms |
| `gemini:gemini-3.5-flash-lite` | 2,2% | 0% | | 1533 ms |
| `gemini:gemini-transcribe-1` | 3,3% | 0% | rỗng cả 3 | 766 ms |
| `gemini:gemini-transcribe-1` + từ vựng gợi ý | 0% | 0% | rỗng cả 3 | 637 ms (qua Gateway) |

Câu mẫu là giọng máy, biết trước lời. Chưa đo giọng người học thật.

- **Từ vựng gợi ý** (`services/speech/vocabulary.ts`) chỉ gửi ở `/speech/transcribe`. `/speech/assess` không nhận từ vựng hay câu mẫu, vì như vậy là chấm theo đáp án.
- **Chữ rỗng** nghĩa là không có lời nói, không phải lỗi.
- **Whisper bịa câu khi im lặng:** WAV gần như im thì không gọi nhà cung cấp. WAV nhỏ tiếng mà chữ trả về trùng khít một câu bịa đã biết thì coi là rỗng. Nói to bình thường không bị bỏ câu. `no_speech_prob` không phân biệt được im lặng với lời nói nên không dùng.
- **Chữ số:** model viết "2" cho "hai", nên A3 đổi số trong lời chép thành chữ trước khi so.

**Vì sao có `STT_CHAIN_CONSENT4`:** bảng xin đồng ý bản 3 nói giọng nói tới Groq trước, Google chỉ khi Groq bận. Đưa Google lên đầu là khác điều người học đã đồng ý. App cũ không gửi `voiceConsent` nên luôn đi `STT_CHAIN`. Chỉ bật biến này sau khi app có bảng đồng ý bản 4 đã phát hành. Đề xuất: `gemini:gemini-transcribe-1,gemini,groq:whisper-large-v3`. Tắt lại: xóa biến và khởi động lại Gateway.

## 5. Chạy thử thật

```powershell
pnpm --filter @vietlearning/gateway build
$env:LLM_CHAIN='gemini,openrouter:google/gemma-4-31b-it:free'; node apps/gateway/scripts/ai-chain-smoke.mjs
```

Đọc khóa từ `%USERPROFILE%\.becutit\gateway.env`, in nguồn đã trả lời, độ trễ và token; không in khóa. Thêm `ai-chat-smoke.mjs` (một lượt `/v1/chat/turn` qua `app.inject`, in `x-ai-provider` và `remaining`) và `ai-stt-smoke.mjs [tệp.wav]` (STT thật). Thử dự phòng: `LLM_CHAIN='gemini:ten-model-khong-ton-tai,openrouter:...'` (nguồn đầu 404 ⇒ nguồn sau trả lời). Danh sách model free của OpenRouter đổi theo thời gian: `curl https://openrouter.ai/api/v1/models` rồi lọc `:free`.

## Gọi trực tiếp (bản thử)

- `LIVE_CALL_ENABLED` là công tắc duy nhất cho bản thử. Khi đặt `true` trên Gateway có `GEMINI_API_KEY`, mọi app bản này kết nối tới Gateway đó đều thấy bản thử, không riêng chủ dự án. Chọn model, giọng và nhịp bằng `LIVE_MODEL`, `LIVE_VOICE`, `LIVE_HEARTBEAT_SECONDS`.
- Mở phiên cần đồng ý `live` bản 1 trở lên trong DB. Gọi video cần thêm đồng ý `liveVideo` bản 1 trở lên.
- `LIVE_MAX_CALL_SECONDS`, `LIVE_MAX_SECONDS_PER_DAY`, `LIVE_MAX_SESSIONS_PER_DAY` và `GLOBAL_MAX_LIVE_SECONDS_PER_DAY` giới hạn mỗi cuộc, mỗi người và toàn app. Trần chung 0 chặn mở phiên. Tài khoản khách áp dụng `GUEST_QUOTA_FACTOR` cho hạn mức ngày.
- Gateway giữ trước tối đa số giây còn lại của người dùng, với tối thiểu 60 giây mới mở được. Kết thúc sớm tính ít nhất 30 giây. Mất ba nhịp tính đến nhịp cuối cộng ba chu kỳ. Hết hạn hoặc khởi động lại tính hết số giây đã giữ. Phần dư hoàn vào ngày đã giữ theo giờ Việt Nam.
- Đặt `LIVE_CALL_ENABLED=false` rồi khởi động lại Gateway để dừng cấp phiên mới. Cuộc gọi đang chạy nối WebSocket trực tiếp với Google nên không ngắt ngay. Gateway lưu phiên trong RAM, nên sau khi khởi động lại sẽ trả 404 khi app gửi nhịp tiếp theo tới Gateway đã lên lại. App nhận 404 thì kết thúc cuộc gọi. App gửi nhịp mặc định mỗi 20 giây.
- Nếu app chưa nhận 404, bộ đếm của app vẫn kết thúc cuộc gọi khi đến hạn phiên. Hạn tính từ lúc Gateway giữ giây cho phiên, tối đa `LIVE_MAX_CALL_SECONDS` (mặc định 300 giây, có thể ngắn hơn theo số giây còn lại). Khóa tạm đã cấp có `expireTime` đúng mốc đó, là hạn gửi dữ liệu trên kết nối. Mốc `newSessionExpireTime` chỉ cho phép bắt đầu phiên trong tối đa 60 giây đầu. [Tài liệu khóa tạm của Gemini Live](https://aistudio.google.com/docs/live-api/ephemeral-tokens#create-a-token)

### Gia sư chữ trên bản thử báo "đang bận" (đo 30/12/2026)

Bản thử đang đặt `LLM_CHAIN=gemini`, tức là không có nguồn dự phòng: Gemini lỗi là người học nhận `503 llm_busy`. Log trên máy chủ (khoảng 2 tuần): 54 lượt trả lời (trung vị 1,4 s, p90 5,3 s, lâu nhất 7,1 s), 6 lượt Gemini trả 503, 2 lượt quá 8 giây, 1 lượt bị ngắt mạch.

| Nguồn (prompt gia sư thật) | Thời gian | Kết quả |
|---|---|---|
| `gemini:gemini-3.5-flash-lite` | 5,4 s · 1,5 s · 0,9 s · quá 8 s | 1/4 lượt `llm_busy` |
| `groq:qwen/qwen3.8-27b` | 0,5–0,8 s | 4/4 trả lời, khoảng 900 token mỗi lượt |
| `groq:openai/gpt-oss-120b` | 1,0–1,4 s | 4/4 trả lời, khoảng 1.500 token mỗi lượt |

Đã áp dụng trên bản thử ngày 30/12/2026 (chủ dự án duyệt), chỉ đổi cấu hình: `LLM_CHAIN=gemini,groq:qwen/qwen3.8-27b`. Gemini vẫn đứng đầu (6 giây), Groq nhận phần còn lại (3 giây). Groq đã có trong chính sách quyền riêng tư và lời xin đồng ý ("Groq khi Google bận"). Trần 8.000 token/phút của gói miễn phí: tối đa khoảng 8 lượt dự phòng mỗi phút khi lịch sử trống, thực tế chỉ vài lượt vì prompt có lịch sử dài hơn.

Hai điểm đi kèm:
- **Ảnh:** `VISION_CHAIN=gemini` cũng chỉ một nguồn. Đã đặt `VISION_CHAIN=gemini,groq:qwen/qwen3.8-27b`; trước đó đã thử ép Gemini lỗi, Groq đọc đúng ảnh mẫu sau 1,5 s (khoảng 2.200 token).
- **Nhập bài bằng AI (quản trị)** dùng chung `LLM_CHAIN`: khi có nguồn thứ hai, lượt sửa đầu ra sai định dạng chuyển sang Groq thay vì hỏi lại Gemini, đoạn tài liệu lớn có thể vượt trần token của Groq. Muốn tách chuỗi riêng thì làm sau PR #553.
