# Gộp xung đột kiểm thử TTS

Phiên Codex giữ các ca từ `origin/main` và các ca LocalTtsProvider/VieNeu trong `apps/gateway/test/tts.test.mjs`. Xung đột nằm ở phần import. Đã kiểm tra tệp còn đủ 26 ca và hết dấu xung đột.

`node --test apps/gateway/test/tts.test.mjs apps/gateway/test/admin-content-audio-synthesize.test.mjs` chạy đạt 7 ca admin. Tệp TTS chưa nạp được vì bản build cũ thiếu `rimeReading`. `corepack pnpm --filter @vietlearning/gateway... build` dừng với `EPERM` khi đọc bộ đệm pnpm.
